import os
import secrets
from pathlib import Path


class Config:
    # --- CONFIGURACIÓN PRINCIPAL ---
    PORT = 5002
    REQUIRE_AUTH = False  # True: Pide contraseña siempre. False: Acceso directo.
    ENABLE_ENCRYPTION = False  # True: Oculta/Renombra archivos. False: Los deja intactos.

    SECRET_KEY = secrets.token_hex(32)
    VAULT_DIR = Path(r"F:\1. RECUERDOS DE JESSICA")
    DATA_DIR = Path(__file__).parent / ".vaultdata"
    MAP_FILE = DATA_DIR / "map.json"
    HIDDEN_EXT = ".kkk"

    # --- OPTIMIZACIÓN PARA HDD LENTO ---
    CHUNK_READ = 1024 * 1024  # 1 MB por chunk para evitar lecturas pequeñas constantes
    FFMPEG_TIMEOUT = 60  # Segundos de espera para discos lentos
    CACHE_TTL = 300  # Segundos que dura la caché del escáner en memoria (5 min)
    HEARTBEAT_TIMEOUT = 20  # Segundos de tolerancia para el auto-bloqueo

    MEDIA_EXT = {
        'video': {'.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm', '.m4v', '.ts', '.mpeg', '.mpg'},
        'image': {'.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.tiff', '.heic'},
        'audio': {'.mp3', '.wav', '.flac', '.aac', '.ogg', '.wma', '.m4a', '.opus'},
    }
    ALL_EXT = {e for s in MEDIA_EXT.values() for e in s}

    MIME = {
        '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
        '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4',
        '.wmv': 'video/x-ms-wmv', '.flv': 'video/x-flv', '.ts': 'video/mp2t',
        '.mpeg': 'video/mpeg', '.mpg': 'video/mpeg',
        '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
        '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
        '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac',
        '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
        '.opus': 'audio/opus', '.wma': 'audio/x-ms-wma',
    }


Config.DATA_DIR.mkdir(parents=True, exist_ok=True)
(Config.DATA_DIR / "thumbs").mkdir(parents=True, exist_ok=True)
(Config.DATA_DIR / "previews").mkdir(parents=True, exist_ok=True)