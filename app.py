from flask import Flask, send_file
from config import Config
from routes.auth_routes import auth_bp
from routes.media_routes import media_bp
from core.jobs import FFMPEG

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.secret_key = Config.SECRET_KEY

app.register_blueprint(auth_bp)
app.register_blueprint(media_bp)


@app.route("/")
def index():
    return send_file("templates/index.html")


if __name__ == "__main__":
    print(f"\n{'=' * 54}")
    print(f"  VaultMedia v4 (Arquitectura Modular - HDD Optimizado)")
    print(f"  Dir: {Config.VAULT_DIR}")
    print(f"  Local: http://localhost:{Config.PORT}")
    print(f"  Red:   http://0.0.0.0:{Config.PORT}")
    print(f"  Auth Req: {'SI' if Config.REQUIRE_AUTH else 'NO'}")
    print(f"  Encriptación: {'SI' if Config.ENABLE_ENCRYPTION else 'NO'}")
    print(f"{'=' * 54}\n")

    if not Config.VAULT_DIR.exists():
        Config.VAULT_DIR.mkdir(parents=True, exist_ok=True)

    app.run(host="0.0.0.0", port=Config.PORT, debug=False, threaded=True)