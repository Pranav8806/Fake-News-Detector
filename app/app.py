"""
app.py
Flask backend for the Fake News Detector UI.

IMPORTANT: label convention matches the notebook exactly:
    label 1 = FAKE
    label 0 = REAL

Preprocessing (clean_text) also matches the notebook exactly — this MUST stay in
sync with how best_model.pkl / tfidf_vectorizer.pkl were trained, or predictions
will be meaningless.

Features:
    /predict       — analyze pasted text
    /analyze-url   — fetch an article by URL and analyze it
    /health        — simple health check (useful once deployed)
"""

import os
import re
import joblib
import numpy as np
import requests
from bs4 import BeautifulSoup
from flask import Flask, render_template, request, jsonify

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "..", "best_model.pkl")
VECTORIZER_PATH = os.path.join(BASE_DIR, "..", "tfidf_vectorizer.pkl")

MAX_TEXT_LENGTH = 20000          # guard against absurdly large pastes
URL_FETCH_TIMEOUT = 8            # seconds
TOP_EXPLANATION_WORDS = 8        # words shown per side (FAKE-leaning / REAL-leaning)

app = Flask(__name__)

try:
    model = joblib.load(MODEL_PATH)
    vectorizer = joblib.load(VECTORIZER_PATH)
except Exception as e:
    model = None
    vectorizer = None
    print(f"[WARNING] Could not load model/vectorizer: {e}")


def clean_text(text: str) -> str:
    """Same cleaning used in the notebook — keep in sync with training."""
    text = re.sub(r"\W", " ", str(text))   # remove punctuation / non-word characters
    text = re.sub(r"\s+", " ", text)        # collapse extra whitespace
    text = text.lower().strip()             # lowercase
    return text


def extract_article_text(url: str) -> str:
    """Fetch a URL and pull out readable article text (title + paragraphs).

    This is a simple heuristic extractor, not a full readability engine — it
    works well on most news sites but isn't guaranteed to isolate the article
    from surrounding nav/ads text on every site.
    """
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
        )
    }
    resp = requests.get(url, headers=headers, timeout=URL_FETCH_TIMEOUT)
    resp.raise_for_status()

    content_type = resp.headers.get("Content-Type", "")
    if "text/html" not in content_type:
        raise ValueError("That URL doesn't appear to point to an HTML page.")

    soup = BeautifulSoup(resp.text, "html.parser")

    for tag in soup(["script", "style", "nav", "header", "footer", "aside", "form"]):
        tag.decompose()

    title = soup.title.get_text(strip=True) if soup.title else ""
    paragraphs = [p.get_text(" ", strip=True) for p in soup.find_all("p")]
    body = " ".join(p for p in paragraphs if len(p.split()) > 4)  # drop short/nav fragments

    article_text = f"{title} {body}".strip()
    if len(article_text.split()) < 15:
        raise ValueError(
            "Couldn't find enough article text on that page. "
            "Try pasting the text directly instead."
        )
    return article_text[:MAX_TEXT_LENGTH]


def explain_prediction(cleaned_text: str, vec, pred: int):
    """Return top words pushing the prediction toward FAKE vs REAL, when the
    loaded model type supports it. Not every model exposes usable weights:
      - Linear models (LogisticRegression, LinearSVC): use `coef_` directly.
      - Tree ensembles (RandomForest): use `feature_importances_` weighted by
        whether the word appeared in this text.
      - KNN / MLP: no direct per-word attribution available -> return None.
    """
    feature_names = vectorizer.get_feature_names_out()
    row = vec.toarray()[0]
    present_idx = np.nonzero(row)[0]
    if len(present_idx) == 0:
        return None

    if hasattr(model, "coef_"):
        coefs = model.coef_[0]
        contributions = row[present_idx] * coefs[present_idx]
        # positive coef pushes toward class 1 (FAKE) in this label convention
        order = np.argsort(contributions)
        fake_idx = order[::-1][:TOP_EXPLANATION_WORDS]
        real_idx = order[:TOP_EXPLANATION_WORDS]
        fake_words = [feature_names[present_idx[i]] for i in fake_idx if contributions[i] > 0]
        real_words = [feature_names[present_idx[i]] for i in real_idx if contributions[i] < 0]
        return {"method": "linear_weights", "fake_words": fake_words, "real_words": real_words}

    if hasattr(model, "feature_importances_"):
        importances = model.feature_importances_
        weighted = row[present_idx] * importances[present_idx]
        order = np.argsort(weighted)[::-1][:TOP_EXPLANATION_WORDS]
        top_words = [feature_names[present_idx[i]] for i in order]
        # Random Forest importances aren't signed, so we can't split fake/real —
        # we report them as "most influential words" instead.
        return {"method": "feature_importance", "top_words": top_words}

    return None  # KNN, MLP, or any other model without exposed weights


def run_prediction(text: str):
    """Shared prediction logic used by both /predict and /analyze-url."""
    cleaned = clean_text(text)
    if not cleaned.strip():
        raise ValueError("Text became empty after cleaning. Try a longer article.")

    vec = vectorizer.transform([cleaned])
    pred = int(model.predict(vec)[0])   # 1 = FAKE, 0 = REAL

    try:
        proba = model.predict_proba(vec)[0]
        confidence = float(proba[pred])
    except AttributeError:
        confidence = 0.75  # fallback for models without predict_proba

    label = "FAKE" if pred == 1 else "REAL"
    explanation = explain_prediction(cleaned, vec, pred)

    word_count = len(text.split())

    return {
        "label": label,
        "confidence": round(confidence * 100, 2),
        "word_count": word_count,
        "explanation": explanation,
    }


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/health")
def health():
    return jsonify({
        "status": "ok" if (model is not None and vectorizer is not None) else "degraded",
        "model_loaded": model is not None,
        "vectorizer_loaded": vectorizer is not None,
        "model_type": type(model).__name__ if model is not None else None,
    })


@app.route("/predict", methods=["POST"])
def predict():
    if model is None or vectorizer is None:
        return jsonify({"error": "Model not loaded on the server."}), 500

    try:
        data = request.get_json(silent=True) or {}
        text = data.get("text", "").strip()

        if not text:
            return jsonify({"error": "Please provide article text to analyze."}), 400
        if len(text) > MAX_TEXT_LENGTH:
            return jsonify({"error": f"Text is too long (max {MAX_TEXT_LENGTH} characters)."}), 400

        result = run_prediction(text)
        return jsonify(result)

    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    except Exception as e:
        return jsonify({"error": f"Prediction failed: {str(e)}"}), 500


@app.route("/analyze-url", methods=["POST"])
def analyze_url():
    if model is None or vectorizer is None:
        return jsonify({"error": "Model not loaded on the server."}), 500

    data = request.get_json(silent=True) or {}
    url = data.get("url", "").strip()

    if not url:
        return jsonify({"error": "Please provide a URL."}), 400
    if not re.match(r"^https?://", url, re.IGNORECASE):
        return jsonify({"error": "URL must start with http:// or https://"}), 400

    try:
        article_text = extract_article_text(url)
        result = run_prediction(article_text)
        result["extracted_text"] = article_text
        return jsonify(result)

    except requests.exceptions.Timeout:
        return jsonify({"error": "That page took too long to respond. Try again or paste the text directly."}), 504
    except requests.exceptions.RequestException as e:
        return jsonify({"error": f"Couldn't fetch that URL: {str(e)}"}), 400
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    except Exception as e:
        return jsonify({"error": f"Analysis failed: {str(e)}"}), 500


if __name__ == "__main__":
    app.run(debug=False, host="0.0.0.0", port=5000)
