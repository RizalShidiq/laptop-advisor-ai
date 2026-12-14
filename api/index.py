import json
import logging
import os
import re
from typing import Any
from urllib.parse import quote_plus, urlparse

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field, field_validator, model_validator

# Muat variabel lingkungan dari .env (berguna saat pengembangan lokal)
load_dotenv()

PUBLIC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public"))
DEFAULT_MODEL = "gemini-2.5-flash"

ALLOWED_PRIMARY_USES = {
    "Kantor & Mahasiswa",
    "Gaming",
    "Kreasi Konten (Video/Desain)",
    "Programming",
}

ALLOWED_PRIORITIES = {
    "Performa",
    "Portabilitas (Ringan)",
    "Daya Tahan Baterai",
    "Kualitas Layar",
}

ALLOWED_OS = {
    "Semua OS",
    "Windows",
    "macOS",
    "Linux",
}

ALLOWED_BRANDS = {
    "ASUS",
    "Lenovo",
    "Acer",
    "HP",
    "Apple",
    "MSI",
    "Dell",
    "Advan",
    "Axioo",
    "Infinix",
}

MIN_BUDGET_IDR = 1_000_000
MAX_BUDGET_IDR = 200_000_000
ALLOWED_RECOMMENDATION_COUNTS = {3, 4, 5}
MAX_PRIORITIES = 2
MAX_PREFERRED_BRANDS = 3

app = Flask(__name__, static_folder=PUBLIC_DIR, static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
if ALLOWED_ORIGINS:
    CORS(app, resources={r"/api/*": {"origins": ALLOWED_ORIGINS}})

ALLOWED_TOKOPEDIA_HOSTS = {"tokopedia.com", "www.tokopedia.com"}
ALLOWED_LAZADA_HOSTS = {"lazada.co.id", "www.lazada.co.id"}


def sanitize_marketplace_url(url: str, allowed_hosts: set[str], fallback_url: str) -> str:
    raw = str(url or "").strip()
    if raw:
        try:
            parsed = urlparse(raw)
            host = (parsed.hostname or "").lower()
            if parsed.scheme == "https" and host in allowed_hosts:
                return raw
        except ValueError:
            pass
    return fallback_url

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


# ----- STRUCTURED OUTPUT SCHEMA (PYDANTIC) -----
class LaptopSpecs(BaseModel):
    CPU: str
    GPU: str
    RAM: str
    Penyimpanan: str


class LaptopScores(BaseModel):
    performa: float = Field(..., description="Skor performa 1-10")
    portabilitas: float = Field(..., description="Skor portabilitas 1-10")
    baterai: float = Field(..., description="Skor daya tahan baterai 1-10")
    layar: float = Field(..., description="Skor kualitas layar 1-10")
    value: float = Field(..., description="Skor value for money 1-10")

    @field_validator("performa", "portabilitas", "baterai", "layar", "value")
    @classmethod
    def clamp_score(cls, v: float) -> float:
        return round(max(0.0, min(10.0, float(v))), 1)


class LaptopRecommendation(BaseModel):
    nama: str
    brand: str
    sistem_operasi: str = "Windows 11"
    harga: str
    harga_min: int
    harga_max: int
    sumber_harga: str
    spesifikasi: LaptopSpecs
    skor: LaptopScores
    penjelasan: str
    link_tokopedia: str
    link_lazada: str

    @model_validator(mode="after")
    def validate_marketplace_links(self) -> "LaptopRecommendation":
        query = quote_plus(self.nama.strip() or "laptop")
        self.link_tokopedia = sanitize_marketplace_url(
            self.link_tokopedia,
            ALLOWED_TOKOPEDIA_HOSTS,
            f"https://www.tokopedia.com/search?q={query}",
        )
        self.link_lazada = sanitize_marketplace_url(
            self.link_lazada,
            ALLOWED_LAZADA_HOSTS,
            f"https://www.lazada.co.id/catalog/?q={query}",
        )
        return self


class RecommendationResponse(BaseModel):
    rekomendasi: list[LaptopRecommendation]


# ----- GEMINI CLIENT & GROUNDING HELPERS -----
def get_gemini_model() -> str:
    return os.environ.get("GEMINI_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL


def is_grounding_enabled() -> bool:
    raw = os.environ.get("ENABLE_GOOGLE_SEARCH_GROUNDING", "true").strip().lower()
    return raw not in {"0", "false", "no", "off"}


def get_gemini_client() -> genai.Client | None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    return genai.Client(api_key=api_key)


def extract_json_text(raw_text: str) -> str:
    """Ekstrak blok JSON valid apabila respons model terbungkus markdown code fence."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        return fence_match.group(1).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        return cleaned[start : end + 1]
    return cleaned


def extract_grounding_info(response: Any) -> dict[str, Any]:
    """Ambil daftar sumber web & query pencarian dari GroundingMetadata Gemini."""
    sources: list[dict[str, str]] = []
    search_queries: list[str] = []
    seen_uris: set[str] = set()

    candidates = getattr(response, "candidates", None) or []
    for candidate in candidates:
        gm = getattr(candidate, "grounding_metadata", None)
        if not gm:
            continue

        queries = getattr(gm, "web_search_queries", None) or []
        for q in queries:
            if isinstance(q, str) and q.strip() and q not in search_queries:
                search_queries.append(q.strip())

        chunks = getattr(gm, "grounding_chunks", None) or []
        for chunk in chunks:
            web = getattr(chunk, "web", None)
            if not web:
                continue
            uri = (getattr(web, "uri", None) or "").strip()
            title = (getattr(web, "title", None) or "").strip()
            if uri.startswith(("https://", "http://")) and uri not in seen_uris:
                seen_uris.add(uri)
                sources.append({
                    "title": title or uri,
                    "uri": uri,
                })
                if len(sources) >= 6:
                    break

    return {
        "grounded": bool(sources or search_queries),
        "search_queries": search_queries[:5],
        "sources": sources,
    }


def generate_with_optional_grounding(
    client: genai.Client,
    model_name: str,
    prompt_template: str,
    use_grounding: bool,
) -> tuple[RecommendationResponse, dict[str, Any]]:
    """
    Panggil Gemini dengan Google Search Grounding (jika diaktifkan).
    Jika kombinasi tools + response_schema ditolak oleh model/API (400),
    otomatis fallback ke mode grounding JSON-prompt lalu ke mode structured non-grounding.
    """
    if use_grounding:
        google_search_tool = types.Tool(google_search=types.GoogleSearch())
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prompt_template,
                config=types.GenerateContentConfig(
                    tools=[google_search_tool],
                    response_mime_type="application/json",
                    response_schema=RecommendationResponse,
                    temperature=0.7,
                ),
            )
            if response.text:
                parsed = RecommendationResponse.model_validate_json(extract_json_text(response.text))
                return parsed, extract_grounding_info(response)
        except genai_errors.APIError as e:
            if getattr(e, "code", None) != 400:
                raise
            logger.warning(
                "Kombinasi Google Search + response_schema ditolak (400) pada model %s; mencoba fallback grounding JSON-prompt.",
                model_name,
            )
            try:
                json_only_prompt = (
                    prompt_template
                    + '\n\nPENTING: Kembalikan HANYA objek JSON valid tanpa teks pengantar atau markdown, dengan root key "rekomendasi".'
                )
                response = client.models.generate_content(
                    model=model_name,
                    contents=json_only_prompt,
                    config=types.GenerateContentConfig(
                        tools=[google_search_tool],
                        temperature=0.7,
                    ),
                )
                if response.text:
                    parsed = RecommendationResponse.model_validate_json(extract_json_text(response.text))
                    return parsed, extract_grounding_info(response)
            except (genai_errors.APIError, ValueError, json.JSONDecodeError) as fallback_err:
                if isinstance(fallback_err, genai_errors.APIError) and getattr(fallback_err, "code", None) != 400:
                    raise
                logger.warning(
                    "Fallback grounding gagal (%s); beralih ke structured JSON tanpa Google Search.",
                    fallback_err,
                )

    # Mode standar (atau fallback akhir) tanpa Google Search Grounding
    response = client.models.generate_content(
        model=model_name,
        contents=prompt_template,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=RecommendationResponse,
            temperature=0.7,
        ),
    )
    if not response.text:
        raise ValueError("Model mengembalikan respons kosong.")
    parsed = RecommendationResponse.model_validate_json(extract_json_text(response.text))
    return parsed, {"grounded": False, "search_queries": [], "sources": []}


# ----- INPUT VALIDATION -----
def is_strict_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def validate_recommendation_payload(data: Any) -> tuple[dict[str, Any] | None, str | None]:
    if not isinstance(data, dict):
        return None, "Format request tidak valid. Harap kirim payload JSON."

    budget_min = data.get("budget_min")
    budget_max = data.get("budget_max")
    primary_use = data.get("primary_use")
    priorities = data.get("priorities")
    recommendation_count = data.get("recommendation_count", 3)
    preferred_os = data.get("preferred_os", "Semua OS")
    preferred_brands = data.get("preferred_brands", [])

    if not is_strict_int(budget_min) or not is_strict_int(budget_max):
        return None, "Rentang anggaran harus berupa angka bilangan bulat dalam Rupiah."

    if budget_min < MIN_BUDGET_IDR or budget_max > MAX_BUDGET_IDR or budget_max <= budget_min:
        return (
            None,
            f"Rentang anggaran tidak valid (minimal Rp {MIN_BUDGET_IDR:,}, maksimal Rp {MAX_BUDGET_IDR:,}, dan batas atas harus lebih besar dari batas bawah).",
        )

    if not is_strict_int(recommendation_count) or recommendation_count not in ALLOWED_RECOMMENDATION_COUNTS:
        return None, "Jumlah rekomendasi harus bernilai 3, 4, atau 5."

    if not isinstance(primary_use, str) or primary_use not in ALLOWED_PRIMARY_USES:
        return None, "Kategori penggunaan utama tidak valid."

    if not isinstance(priorities, list) or len(priorities) == 0 or len(priorities) > MAX_PRIORITIES:
        return None, f"Pilih minimal 1 dan maksimal {MAX_PRIORITIES} prioritas utama."

    unique_priorities: list[str] = []
    for item in priorities:
        if not isinstance(item, str) or item not in ALLOWED_PRIORITIES:
            return None, "Terdapat pilihan prioritas utama yang tidak valid."
        if item not in unique_priorities:
            unique_priorities.append(item)

    if not isinstance(preferred_os, str) or preferred_os not in ALLOWED_OS:
        return None, "Pilihan sistem operasi (OS) tidak valid."

    if not isinstance(preferred_brands, list) or len(preferred_brands) > MAX_PREFERRED_BRANDS:
        return None, f"Filter merek maksimal berisi {MAX_PREFERRED_BRANDS} pilihan."

    unique_brands: list[str] = []
    for brand in preferred_brands:
        if not isinstance(brand, str) or brand not in ALLOWED_BRANDS:
            return None, "Terdapat pilihan merek yang tidak valid."
        if brand not in unique_brands:
            unique_brands.append(brand)

    if preferred_os == "macOS" and unique_brands and "Apple" not in unique_brands:
        return None, "Sistem operasi macOS hanya tersedia pada laptop merek Apple. Kosongkan filter merek atau pilih Apple."

    return {
        "budget_min": budget_min,
        "budget_max": budget_max,
        "primary_use": primary_use,
        "priorities": unique_priorities,
        "recommendation_count": recommendation_count,
        "preferred_os": preferred_os,
        "preferred_brands": unique_brands,
    }, None


# ----- ROUTES -----
@app.route("/")
def serve_index():
    return send_from_directory(PUBLIC_DIR, "index.html")


@app.route("/api/health", methods=["GET"])
def health_check():
    return jsonify({
        "status": "ok",
        "model": get_gemini_model(),
        "grounding_enabled": is_grounding_enabled(),
        "api_key_configured": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
    }), 200


@app.route("/api/get-recommendation", methods=["POST"])
def get_recommendation():
    payload = request.get_json(silent=True)
    validated, error_message = validate_recommendation_payload(payload)
    if error_message or validated is None:
        return jsonify({"error": error_message, "rekomendasi": []}), 400

    client = get_gemini_client()
    if client is None:
        logger.error("GEMINI_API_KEY tidak ditemukan di environment.")
        return jsonify({
            "error": "Layanan AI belum dikonfigurasi di server. Pastikan GEMINI_API_KEY sudah diatur.",
            "rekomendasi": [],
        }), 503

    budget_min = validated["budget_min"]
    budget_max = validated["budget_max"]
    primary_use = validated["primary_use"]
    priorities_str = ", ".join(validated["priorities"])
    recommendation_count = validated["recommendation_count"]
    preferred_os = validated["preferred_os"]
    preferred_brands = validated["preferred_brands"]

    os_instruction = (
        "Semua sistem operasi (Windows, macOS, atau Linux)"
        if preferred_os == "Semua OS"
        else f"HANYA laptop dengan sistem operasi {preferred_os}"
    )
    brand_instruction = (
        "Bebas (pilih merek terbaik di pasar Indonesia)"
        if not preferred_brands
        else f"Prioritaskan/batasi HANYA pada merek: {', '.join(preferred_brands)}"
    )

    prompt_template = f"""
Anda adalah seorang ahli teknologi yang sangat berpengalaman dalam merekomendasikan laptop di pasar Indonesia.
Tugas Anda adalah memberikan tepat {recommendation_count} rekomendasi laptop terbaik berdasarkan kebutuhan spesifik pengguna.
Gunakan informasi pasar dan harga laptop Indonesia terkini bila pencarian web tersedia.

Data profil pengguna:
- Rentang Budget: Rp {budget_min:,} hingga Rp {budget_max:,}
- Kebutuhan Utama: {primary_use}
- Prioritas Utama: {priorities_str}
- Preferensi Sistem Operasi (OS): {os_instruction}
- Filter Merek: {brand_instruction}

Instruksi Jawaban:
1. Analisis kebutuhan pengguna secara mendalam sesuai pasar Indonesia.
2. Pilih {recommendation_count} model laptop paling relevan yang sesuai rentang anggaran, preferensi OS, dan filter merek di atas.
3. Untuk setiap laptop, lengkapi semua field sesuai skema JSON:
   - "nama": Nama lengkap model laptop.
   - "brand": Nama merek huruf kecil (contoh: "asus", "lenovo", "apple", "acer", "hp", "dell", "msi", "advan", "axioo", "infinix").
   - "sistem_operasi": Sistem operasi bawaan/utama (contoh: "Windows 11", "macOS", "Linux").
   - "harga": Estimasi rentang harga dalam format string (contoh: "10.000.000 - 12.000.000").
   - "harga_min": Estimasi harga terendah dalam Rupiah (bilangan bulat murni, contoh: 10000000).
   - "harga_max": Estimasi harga tertinggi dalam Rupiah (bilangan bulat murni, contoh: 12000000).
   - "sumber_harga": Sumber estimasi harga dan tahun (contoh: "Tokopedia, 2026").
   - "spesifikasi": Objek berisi "CPU", "GPU", "RAM", dan "Penyimpanan".
   - "skor": Nilai 1.0 hingga 10.0 untuk "performa", "portabilitas", "baterai", "layar", dan "value".
   - "penjelasan": Penjelasan ringkas dalam Bahasa Indonesia mengapa laptop ini cocok untuk profil pengguna.
   - "link_tokopedia": URL pencarian Tokopedia yang diawali https://www.tokopedia.com/search?q=...
   - "link_lazada": URL pencarian Lazada yang diawali https://www.lazada.co.id/catalog/?q=...
"""

    model_name = get_gemini_model()
    use_grounding = is_grounding_enabled()

    try:
        parsed, grounding_info = generate_with_optional_grounding(
            client=client,
            model_name=model_name,
            prompt_template=prompt_template,
            use_grounding=use_grounding,
        )

        result_payload = parsed.model_dump()
        result_payload["meta"] = {
            "model": model_name,
            "grounded": grounding_info["grounded"],
            "search_queries": grounding_info["search_queries"],
            "sources": grounding_info["sources"],
        }
        return jsonify(result_payload), 200

    except genai_errors.APIError as e:
        logger.exception("Gemini API error (code=%s, model=%s): %s", getattr(e, "code", None), model_name, e)
        status_code = getattr(e, "code", 502)
        if status_code == 429:
            return jsonify({
                "error": "Batas permintaan layanan AI sedang penuh. Tunggu sebentar lalu coba lagi.",
                "rekomendasi": [],
            }), 429
        if status_code in (401, 403):
            return jsonify({
                "error": "Autentikasi ke layanan AI gagal. Periksa kembali konfigurasi GEMINI_API_KEY.",
                "rekomendasi": [],
            }), 502
        return jsonify({
            "error": "Layanan AI sedang mengalami gangguan. Silakan coba beberapa saat lagi.",
            "rekomendasi": [],
        }), 502

    except Exception:
        logger.exception("Kesalahan tak terduga saat memproses rekomendasi (model=%s).", model_name)
        return jsonify({
            "error": "Terjadi kesalahan internal saat memproses rekomendasi. Silakan coba lagi.",
            "rekomendasi": [],
        }), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=os.environ.get("FLASK_DEBUG") == "1")
