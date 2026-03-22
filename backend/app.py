import os
import sqlite3
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt
from dotenv import load_dotenv
from flask import Flask, current_app, g, has_app_context, jsonify, request
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash


load_dotenv()


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE_PATH = os.path.join(BASE_DIR, "data", "app.db")
USER_PROFILE_COLUMNS = {
    "dob": "TEXT",
    "phone": "TEXT",
    "emergency_contact": "TEXT",
}


def create_app() -> Flask:
    app = Flask(__name__)
    app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "change-this-in-production")
    app.config["JWT_EXPIRY_HOURS"] = int(os.getenv("JWT_EXPIRY_HOURS", "24"))
    app.config["DATABASE"] = os.getenv("DATABASE_PATH", DATABASE_PATH)

    os.makedirs(os.path.dirname(app.config["DATABASE"]), exist_ok=True)
    CORS(app, resources={r"/api/*": {"origins": "*"}})

    with app.app_context():
        init_db()

    @app.get("/api/health")
    def health_check():
        return jsonify({"status": "ok", "message": "Flask auth backend is running"})

    @app.post("/api/auth/register")
    def register():
        payload = request.get_json(silent=True) or {}
        name = (payload.get("name") or "").strip()
        dob = (payload.get("dob") or "").strip()
        phone = (payload.get("phone") or "").strip()
        email = (payload.get("email") or "").strip().lower()
        emergency_contact = (payload.get("emergency") or payload.get("emergency_contact") or "").strip()
        password = payload.get("password") or ""

        if not name or not dob or not phone or not email or not emergency_contact or not password:
            return jsonify({
                "error": "Name, DOB, phone, email, emergency contact, and password are required"
            }), 400

        if len(password) < 8:
            return jsonify({"error": "Password must be at least 8 characters long"}), 400

        db = get_db()
        existing_user = db.execute(
            "SELECT id FROM users WHERE email = ?",
            (email,),
        ).fetchone()

        if existing_user:
            return jsonify({"error": "A user with this email already exists"}), 409

        password_hash = generate_password_hash(password)
        created_at = utc_now()

        cursor = db.execute(
            """
            INSERT INTO users (
                name,
                dob,
                phone,
                email,
                emergency_contact,
                password_hash,
                created_at,
                updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                name,
                dob,
                phone,
                email,
                emergency_contact,
                password_hash,
                created_at,
                created_at,
            ),
        )
        db.commit()

        user = get_user_by_id(cursor.lastrowid)
        token = generate_token(app.config["SECRET_KEY"], user["id"], app.config["JWT_EXPIRY_HOURS"])

        return jsonify({"message": "User registered successfully", "token": token, "user": serialize_user(user)}), 201

    @app.post("/api/auth/login")
    def login():
        payload = request.get_json(silent=True) or {}
        email = (payload.get("email") or "").strip().lower()
        password = payload.get("password") or ""

        if not email or not password:
            return jsonify({"error": "Email and password are required"}), 400

        user = get_user_by_email(email)
        if not user or not check_password_hash(user["password_hash"], password):
            return jsonify({"error": "Invalid email or password"}), 401

        token = generate_token(app.config["SECRET_KEY"], user["id"], app.config["JWT_EXPIRY_HOURS"])
        return jsonify({"message": "Login successful", "token": token, "user": serialize_user(user)})

    @app.get("/api/auth/me")
    @token_required
    def me():
        return jsonify({"user": serialize_user(g.current_user)})

    @app.put("/api/auth/me")
    @token_required
    def update_me():
        payload = request.get_json(silent=True) or {}
        name = (payload.get("name") or "").strip()
        dob = (payload.get("dob") or "").strip()
        phone = (payload.get("phone") or "").strip()
        emergency_contact = (payload.get("emergency") or payload.get("emergency_contact") or "").strip()

        if not name or not dob or not phone or not emergency_contact:
            return jsonify({
                "error": "Name, DOB, phone, and emergency contact are required"
            }), 400

        db = get_db()
        db.execute(
            """
            UPDATE users
            SET name = ?, dob = ?, phone = ?, emergency_contact = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                name,
                dob,
                phone,
                emergency_contact,
                utc_now(),
                g.current_user["id"],
            ),
        )
        db.commit()

        updated_user = get_user_by_id(g.current_user["id"])
        return jsonify({"message": "Profile updated successfully", "user": serialize_user(updated_user)})

    @app.delete("/api/auth/me")
    @token_required
    def delete_me():
        db = get_db()
        db.execute("DELETE FROM users WHERE id = ?", (g.current_user["id"],))
        db.commit()
        return jsonify({"message": "Account deleted successfully"})

    @app.post("/api/auth/change-password")
    @token_required
    def change_password():
        payload = request.get_json(silent=True) or {}
        current_password = payload.get("current_password") or ""
        new_password = payload.get("new_password") or ""

        if not current_password or not new_password:
            return jsonify({"error": "Current password and new password are required"}), 400

        if len(new_password) < 8:
            return jsonify({"error": "New password must be at least 8 characters long"}), 400

        if not check_password_hash(g.current_user["password_hash"], current_password):
            return jsonify({"error": "Current password is incorrect"}), 401

        password_hash = generate_password_hash(new_password)
        db = get_db()
        db.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (password_hash, utc_now(), g.current_user["id"]),
        )
        db.commit()

        updated_user = get_user_by_id(g.current_user["id"])
        return jsonify({"message": "Password updated successfully", "user": serialize_user(updated_user)})

    @app.get("/api/users")
    def get_users():
        db = get_db()
        users = db.execute(
            "SELECT id, name, email, dob, phone, emergency_contact, created_at, updated_at FROM users"
        ).fetchall()
        return jsonify({"users": [serialize_user(user) for user in users]})

    @app.teardown_appcontext
    def close_connection(_exception):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    return app


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        g.db = sqlite3.connect(current_app_database())
        g.db.row_factory = sqlite3.Row
    return g.db


def current_app_database() -> str:
    if has_app_context():
        return current_app.config["DATABASE"]
    return DATABASE_PATH


def init_db() -> None:
    db = sqlite3.connect(current_app_database())
    db.row_factory = sqlite3.Row
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            dob TEXT,
            phone TEXT,
            email TEXT NOT NULL UNIQUE,
            emergency_contact TEXT,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    ensure_user_columns(db)
    db.commit()
    db.close()


def ensure_user_columns(db: sqlite3.Connection) -> None:
    existing_columns = {
        row["name"] for row in db.execute("PRAGMA table_info(users)").fetchall()
    }

    for column_name, column_type in USER_PROFILE_COLUMNS.items():
        if column_name not in existing_columns:
            db.execute(f"ALTER TABLE users ADD COLUMN {column_name} {column_type}")


def get_user_by_email(email: str):
    return get_db().execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()


def get_user_by_id(user_id: int):
    return get_db().execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def serialize_user(user: sqlite3.Row) -> dict:
    return {
        "id": user["id"],
        "name": user["name"],
        "dob": user["dob"],
        "phone": user["phone"],
        "email": user["email"],
        "emergency_contact": user["emergency_contact"],
        "created_at": user["created_at"],
        "updated_at": user["updated_at"],
    }


def generate_token(secret_key: str, user_id: int, expiry_hours: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + timedelta(hours=expiry_hours),
    }
    return jwt.encode(payload, secret_key, algorithm="HS256")


def token_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        token = auth_header.replace("Bearer ", "", 1).strip()

        if not token:
            return jsonify({"error": "Authorization token is required"}), 401

        try:
            payload = jwt.decode(
                token,
                current_app.config["SECRET_KEY"],
                algorithms=["HS256"],
            )
            user = get_user_by_id(int(payload["sub"]))
        except jwt.ExpiredSignatureError:
            return jsonify({"error": "Token has expired"}), 401
        except (jwt.InvalidTokenError, ValueError, TypeError):
            return jsonify({"error": "Invalid token"}), 401

        if not user:
            return jsonify({"error": "User not found"}), 404

        g.current_user = user
        return view(*args, **kwargs)

    return wrapped


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


app = create_app()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=False)
