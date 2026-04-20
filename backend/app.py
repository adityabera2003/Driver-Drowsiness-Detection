import json
import logging
import os
import random
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt
import resend
from dotenv import load_dotenv
from flask import Flask, current_app, g, has_app_context, jsonify, redirect, render_template_string, request, session
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash

from admin_views import DASHBOARD_TEMPLATE, LOGIN_TEMPLATE


load_dotenv()


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE_PATH = os.path.join(BASE_DIR, "data", "app.db")
USER_PROFILE_COLUMNS = {
    "dob": "TEXT",
    "phone": "TEXT",
    "emergency_contact": "TEXT",
}
OTP_EXPIRY_MINUTES = 10
otp_store: dict[str, dict[str, str]] = {}
verified_users: dict[str, str] = {}
logger = logging.getLogger(__name__)


def create_app() -> Flask:
    app = Flask(__name__)
    app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "change-this-in-production")
    app.config["JWT_EXPIRY_HOURS"] = int(os.getenv("JWT_EXPIRY_HOURS", "24"))
    app.config["DATABASE"] = os.getenv("DATABASE_PATH", DATABASE_PATH)
    app.config["OTP_DEBUG"] = os.getenv("OTP_DEBUG", "false").strip().lower() == "true"
    app.config["SESSION_COOKIE_HTTPONLY"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"

    os.makedirs(os.path.dirname(app.config["DATABASE"]), exist_ok=True)
    CORS(app, resources={r"/api/*": {"origins": "*"}})

    with app.app_context():
        init_db()

    # ── Public API ────────────────────────────────────────────────────────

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
                name, dob, phone, email, emergency_contact,
                password_hash, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (name, dob, phone, email, emergency_contact, password_hash, created_at, created_at),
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
            (name, dob, phone, emergency_contact, utc_now(), g.current_user["id"]),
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

    @app.post("/api/auth/forgot-password")
    def forgot_password():
        cleanup_otp_state()

        payload = request.get_json(silent=True) or {}
        email = (payload.get("email") or "").strip().lower()

        if not email:
            return jsonify({"error": "Email is required"}), 400

        user = get_user_by_email(email)
        if not user:
            return jsonify({"error": "User not found"}), 404

        otp = f"{random.randint(100000, 999999):06d}"
        otp_store[email] = {"otp": otp, "expires_at": otp_expiry_time()}
        verified_users.pop(email, None)

        if current_app.config["OTP_DEBUG"]:
            print_debug_otp(email, otp)
            return jsonify({
                "message": "OTP sent successfully",
                "debug": True,
                "otp": otp,
                "expires_in_minutes": OTP_EXPIRY_MINUTES,
            })

        if not resend_configured():
            logger.error("OTP email requested for %s but Resend credentials are missing", email)
            return jsonify({"error": "Email service is not configured on the server"}), 503

        if not send_email(email, otp):
            otp_store.pop(email, None)
            return jsonify({"error": "Failed to send OTP email. Please try again later."}), 502

        return jsonify({
            "message": "OTP sent successfully",
            "debug": False,
            "expires_in_minutes": OTP_EXPIRY_MINUTES,
        })

    @app.post("/api/auth/verify-otp")
    def verify_otp():
        cleanup_otp_state()

        payload = request.get_json(silent=True) or {}
        email = (payload.get("email") or "").strip().lower()
        otp = (payload.get("otp") or "").strip()

        if not email or not otp:
            return jsonify({"error": "Email and OTP are required"}), 400

        stored_otp = otp_store.get(email)
        if not stored_otp:
            return jsonify({"error": "OTP not found or expired"}), 400

        if stored_otp["otp"] != otp:
            return jsonify({"error": "Invalid OTP"}), 400

        otp_store.pop(email, None)
        verified_users[email] = otp_expiry_time()

        return jsonify({
            "message": "OTP verified successfully",
            "reset_window_minutes": OTP_EXPIRY_MINUTES,
        })

    @app.post("/api/auth/reset-password")
    def reset_password():
        cleanup_otp_state()

        payload = request.get_json(silent=True) or {}
        email = (payload.get("email") or "").strip().lower()
        password = payload.get("password") or ""

        if not email or not password:
            return jsonify({"error": "Email and password are required"}), 400

        if len(password) < 8:
            return jsonify({"error": "Password must be at least 8 characters long"}), 400

        if email not in verified_users:
            return jsonify({"error": "OTP not verified or expired"}), 403

        user = get_user_by_email(email)
        if not user:
            verified_users.pop(email, None)
            return jsonify({"error": "User not found"}), 404

        db = get_db()
        db.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE email = ?",
            (generate_password_hash(password), utc_now(), email),
        )
        db.commit()

        verified_users.pop(email, None)
        return jsonify({"message": "Password reset successful"})

    # ── Trip sync API (mobile app → backend) ─────────────────────────────

    @app.post("/api/trips")
    @token_required
    def create_trip():
        payload = request.get_json(silent=True) or {}
        started_at = (payload.get("started_at") or "").strip()
        ended_at = (payload.get("ended_at") or "").strip() or None
        duration_seconds = int(payload.get("duration_seconds") or 0)
        avg_score = float(payload.get("avg_score") or 0)
        alerts = int(payload.get("alerts") or 0)
        focus_score = float(payload.get("focus_score") or 0)
        risk_level = (payload.get("risk_level") or "Low").strip()

        if not started_at:
            return jsonify({"error": "started_at is required"}), 400

        if risk_level not in ("Low", "Medium", "High"):
            risk_level = "Low"

        db = get_db()
        cursor = db.execute(
            """
            INSERT INTO trips
              (user_id, started_at, ended_at, duration_seconds, avg_score,
               alerts, focus_score, risk_level, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                g.current_user["id"],
                started_at, ended_at, duration_seconds,
                avg_score, alerts, focus_score, risk_level, utc_now(),
            ),
        )
        db.commit()
        return jsonify({"message": "Trip saved", "id": cursor.lastrowid}), 201

    @app.get("/api/trips")
    @token_required
    def get_trips():
        db = get_db()
        rows = db.execute(
            """
            SELECT id, started_at, ended_at, duration_seconds, avg_score,
                   alerts, focus_score, risk_level, created_at
            FROM trips WHERE user_id = ? ORDER BY started_at DESC
            """,
            (g.current_user["id"],),
        ).fetchall()
        return jsonify({"trips": [serialize_trip(r) for r in rows]})

    # ── /api/users  (JSON API  OR  browser admin dashboard) ──────────────

    @app.route("/api/users", methods=["GET", "POST"])
    def users_endpoint():
        # Requests bearing a JWT are treated as API calls → return JSON.
        if request.headers.get("Authorization", "").startswith("Bearer "):
            return _api_get_users()

        # ── Browser / admin ──────────────────────────────────────────────
        if request.method == "POST":
            return _admin_login()

        # GET: show login form or dashboard
        if not session.get("admin_authenticated"):
            return render_template_string(LOGIN_TEMPLATE, error=None, year=_year())

        return _render_dashboard()

    # ── Admin actions ─────────────────────────────────────────────────────

    @app.get("/api/admin/logout")
    def admin_logout():
        session.clear()
        return redirect("/api/users")

    @app.post("/api/admin/users/<int:user_id>/edit")
    def admin_edit_user(user_id: int):
        if not _admin_auth_ok():
            return redirect("/api/users")

        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip().lower()
        phone = request.form.get("phone", "").strip()
        dob = request.form.get("dob", "").strip()
        emergency_contact = request.form.get("emergency_contact", "").strip()

        if not name or not email:
            return redirect("/api/users")

        db = get_db()
        # Guard: don't collide with another user's email
        clash = db.execute(
            "SELECT id FROM users WHERE email = ? AND id != ?", (email, user_id)
        ).fetchone()
        if clash:
            return redirect("/api/users")

        db.execute(
            """
            UPDATE users
            SET name = ?, email = ?, phone = ?, dob = ?, emergency_contact = ?, updated_at = ?
            WHERE id = ?
            """,
            (name, email, phone, dob, emergency_contact, utc_now(), user_id),
        )
        db.commit()
        return redirect("/api/users")

    @app.post("/api/admin/users/<int:user_id>/delete")
    def admin_delete_user(user_id: int):
        if not _admin_auth_ok():
            return redirect("/api/users")

        db = get_db()
        db.execute("DELETE FROM users WHERE id = ?", (user_id,))
        db.commit()
        return redirect("/api/users")

    @app.get("/api/admin/users/<int:user_id>/trips")
    def admin_user_trips(user_id: int):
        if not session.get("admin_authenticated"):
            return jsonify({"error": "Unauthorized"}), 401

        db = get_db()
        rows = db.execute(
            """
            SELECT id, started_at, ended_at, duration_seconds, avg_score,
                   alerts, focus_score, risk_level, created_at
            FROM trips WHERE user_id = ? ORDER BY started_at DESC LIMIT 50
            """,
            (user_id,),
        ).fetchall()
        trips = [serialize_trip(r) for r in rows]
        # Add a friendly date field for display
        for t in trips:
            try:
                dt = datetime.fromisoformat(t["started_at"])
                t["date"] = dt.strftime("%b %d, %Y  %H:%M")
            except (ValueError, TypeError):
                t["date"] = t["started_at"] or "—"
        return jsonify({"trips": trips})

    @app.teardown_appcontext
    def close_connection(_exception):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    return app


# ── Admin helpers ────────────────────────────────────────────────────────────

def _admin_login():
    password = request.form.get("password", "")
    admin_pw = os.environ.get("ADMIN_PASSWORD", "")

    # Reject if no admin password is configured
    if not admin_pw:
        return render_template_string(
            LOGIN_TEMPLATE,
            error="ADMIN_PASSWORD is not set on the server.",
            year=_year(),
        ), 500

    if not secrets.compare_digest(password, admin_pw):
        return render_template_string(
            LOGIN_TEMPLATE,
            error="Incorrect password. Try again.",
            year=_year(),
        ), 401

    session["admin_authenticated"] = True
    session["admin_csrf"] = secrets.token_hex(32)
    return redirect("/api/users")


def _admin_auth_ok() -> bool:
    if not session.get("admin_authenticated"):
        return False
    form_csrf = request.form.get("csrf_token", "")
    session_csrf = session.get("admin_csrf", "")
    return bool(session_csrf and secrets.compare_digest(form_csrf, session_csrf))


def _render_dashboard():
    db = get_db()

    raw_users = db.execute(
        "SELECT id, name, email, dob, phone, emergency_contact, created_at, updated_at FROM users ORDER BY created_at DESC"
    ).fetchall()

    # Attach per-user trip summary
    users = []
    for u in raw_users:
        row = db.execute(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(alerts),0) AS total_alerts FROM trips WHERE user_id = ?",
            (u["id"],),
        ).fetchone()
        peak = db.execute(
            """
            SELECT risk_level FROM trips WHERE user_id = ?
            ORDER BY CASE risk_level WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END
            LIMIT 1
            """,
            (u["id"],),
        ).fetchone()
        d = dict(u)
        d["trip_count"] = row["cnt"] if row else 0
        d["total_alerts"] = row["total_alerts"] if row else 0
        d["peak_risk"] = peak["risk_level"] if peak else None
        d["joined"] = _fmt_date(u["created_at"])
        d["created_at"] = _fmt_date(u["created_at"])
        d["updated_at"] = _fmt_date(u["updated_at"])
        users.append(d)

    trip_stats = db.execute(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(alerts),0) AS total_alerts FROM trips"
    ).fetchone()

    month_start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
    new_this_month = db.execute(
        "SELECT COUNT(*) AS cnt FROM users WHERE created_at >= ?", (month_start,)
    ).fetchone()["cnt"]

    stats = {
        "total_users": len(users),
        "total_trips": trip_stats["cnt"] if trip_stats else 0,
        "total_alerts": trip_stats["total_alerts"] if trip_stats else 0,
        "new_this_month": new_this_month,
    }

    return render_template_string(
        DASHBOARD_TEMPLATE,
        users=users,
        stats=stats,
        csrf_token=session.get("admin_csrf", ""),
    )


def _api_get_users():
    """Original JSON endpoint — requires valid Bearer token."""
    auth_header = request.headers.get("Authorization", "")
    token = auth_header.replace("Bearer ", "", 1).strip()
    if not token:
        return jsonify({"error": "Authorization token is required"}), 401

    try:
        from flask import current_app as _app
        payload = jwt.decode(token, _app.config["SECRET_KEY"], algorithms=["HS256"])
        user = get_user_by_id(int(payload["sub"]))
    except jwt.ExpiredSignatureError:
        return jsonify({"error": "Token has expired"}), 401
    except (jwt.InvalidTokenError, ValueError, TypeError):
        return jsonify({"error": "Invalid token"}), 401

    if not user:
        return jsonify({"error": "User not found"}), 404

    db = get_db()
    users = db.execute(
        "SELECT id, name, email, dob, phone, emergency_contact, created_at, updated_at FROM users"
    ).fetchall()
    return jsonify({"users": [serialize_user(u) for u in users]})


def _fmt_date(iso: str) -> str:
    try:
        return datetime.fromisoformat(iso).strftime("%b %d, %Y")
    except (ValueError, TypeError):
        return iso or "—"


def _year() -> int:
    return datetime.now(timezone.utc).year


# ── OTP helpers ──────────────────────────────────────────────────────────────

def cleanup_otp_state() -> None:
    now = datetime.now(timezone.utc)

    expired_otp = [
        e for e, p in otp_store.items()
        if datetime.fromisoformat(p["expires_at"]) <= now
    ]
    for e in expired_otp:
        otp_store.pop(e, None)

    expired_verified = [
        e for e, exp in verified_users.items()
        if datetime.fromisoformat(exp) <= now
    ]
    for e in expired_verified:
        verified_users.pop(e, None)


def otp_expiry_time() -> str:
    return (datetime.now(timezone.utc) + timedelta(minutes=OTP_EXPIRY_MINUTES)).isoformat()


def resend_configured() -> bool:
    return bool(os.getenv("RESEND_API_KEY", "").strip() and os.getenv("RESEND_FROM_EMAIL", "").strip())


def print_debug_otp(email: str, otp: str) -> None:
    print(f"OTP for {email}: {otp}")


def send_email(to_email: str, otp: str) -> bool:
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    from_email = os.getenv("RESEND_FROM_EMAIL", "").strip()

    if not api_key or not from_email:
        logger.error("Resend credentials missing; skipping OTP email for %s", to_email)
        return False

    try:
        resend.api_key = api_key
        resend.Emails.send({
            "from": from_email,
            "to": [to_email],
            "subject": "Password Reset OTP",
            "text": f"Your OTP for password reset is: {otp}",
            "html": f"<p>Your OTP is: <strong>{otp}</strong></p>",
        })
        return True
    except Exception as exc:
        logger.exception("Failed to send OTP email to %s: %s", to_email, exc)
        return False


# ── DB helpers ───────────────────────────────────────────────────────────────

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

    db.execute(
        """
        CREATE TABLE IF NOT EXISTS trips (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            started_at TEXT NOT NULL,
            ended_at TEXT,
            duration_seconds INTEGER DEFAULT 0,
            avg_score REAL DEFAULT 0,
            alerts INTEGER DEFAULT 0,
            focus_score REAL DEFAULT 0,
            risk_level TEXT DEFAULT 'Low',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
        """
    )

    ensure_user_columns(db)
    db.commit()
    db.close()


def ensure_user_columns(db: sqlite3.Connection) -> None:
    existing = {row["name"] for row in db.execute("PRAGMA table_info(users)").fetchall()}
    for col, col_type in USER_PROFILE_COLUMNS.items():
        if col not in existing:
            db.execute(f"ALTER TABLE users ADD COLUMN {col} {col_type}")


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


def serialize_trip(trip: sqlite3.Row) -> dict:
    return {
        "id": trip["id"],
        "started_at": trip["started_at"],
        "ended_at": trip["ended_at"],
        "duration_seconds": trip["duration_seconds"],
        "avg_score": trip["avg_score"],
        "alerts": trip["alerts"],
        "focus_score": trip["focus_score"],
        "risk_level": trip["risk_level"],
        "created_at": trip["created_at"],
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
            payload = jwt.decode(token, current_app.config["SECRET_KEY"], algorithms=["HS256"])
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
