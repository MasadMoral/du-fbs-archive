import os
import re
import json
import uuid
import datetime
import time
import shutil
import threading
import logging
from functools import wraps
from collections import defaultdict

from dotenv import load_dotenv

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from itsdangerous import URLSafeSerializer, SignatureExpired
import requests
from google.oauth2 import id_token
from google.auth.transport.requests import Request as GoogleAuthRequest

app = Flask(__name__, static_folder='.', static_url_path='')
load_dotenv()

# ── Configuration ────────────────────────────────────────
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY')
if not app.config['SECRET_KEY']:
    raise ValueError("SECRET_KEY environment variable is required. Set it in .env or export it.")

admin_emails_str = os.environ.get('ADMIN_EMAILS', '')
app.config['ADMIN_EMAILS'] = [
    e.strip().lower() for e in admin_emails_str.split(',') if e.strip()
] if admin_emails_str else []

app.config['UPLOAD_FOLDER'] = os.environ.get('UPLOAD_FOLDER', 'uploads')
app.config['DB_FILE'] = os.environ.get('DB_FILE', 'db.json')
app.config['BACKUP_FOLDER'] = os.environ.get('BACKUP_FOLDER', 'backups')
app.config['MAX_BACKUPS'] = int(os.environ.get('MAX_BACKUPS', '10'))
app.config['MAX_CONTENT_LENGTH'] = int(os.environ.get('MAX_CONTENT_LENGTH', str(100 * 1024 * 1024)))
app.config['RATE_LIMIT_ENABLED'] = os.environ.get('RATE_LIMIT_ENABLED', 'true').lower() == 'true'
app.config['USERS_FILE'] = os.environ.get('USERS_FILE', 'users.json')
app.config['ADMIN_ACTIVITY_LOG'] = os.environ.get('ADMIN_ACTIVITY_LOG', 'admin_activity.log')
app.config['PORT'] = int(os.environ.get('PORT', '5000'))
app.config['FLASK_DEBUG'] = os.environ.get('FLASK_DEBUG', '0') == '1'
app.config['PUBLIC_ACCESS'] = os.environ.get('PUBLIC_ACCESS', 'false').lower() == 'true'
app.config['TELEGRAM_BOT_TOKEN'] = os.environ.get('TELEGRAM_BOT_TOKEN', '')
app.config['TELEGRAM_CHAT_ID'] = os.environ.get('TELEGRAM_CHAT_ID', '')

CORS(app)

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# In-memory rate limiter (no external dependency)
# ---------------------------------------------------------------------------
_rate_limit_store = {}
_rate_limit_lock = threading.Lock()

def rate_limit(max_requests, window_seconds):
    """Decorator that limits an endpoint to `max_requests` per `window_seconds` per IP."""
    def decorator(f):
        @wraps(f)
        def wrapper(*args, **kwargs):
            if not app.config.get('RATE_LIMIT_ENABLED', True):
                return f(*args, **kwargs)
            key = f"{request.remote_addr}:{f.__name__}"
            now = time.time()
            with _rate_limit_lock:
                entries = _rate_limit_store.get(key, [])
                # Keep only entries within the current window
                entries = [t for t in entries if t > now - window_seconds]
                if len(entries) >= max_requests:
                    return jsonify({"error": "Too many requests. Please try again later."}), 429
                entries.append(now)
                _rate_limit_store[key] = entries
            return f(*args, **kwargs)
        return wrapper
    return decorator

serializer = URLSafeSerializer(app.config['SECRET_KEY'], salt='admin-auth')

GOOGLE_CLIENT_ID = os.environ.get('GOOGLE_CLIENT_ID', "102083869455-utuvddqi8fulptsvknos7jq6cda7abm1.apps.googleusercontent.com")

def verify_google_jwt(token):
    """
    Verify a Google ID token using Google's public keys.
    Returns payload dict on success, None on failure.
    """
    try:
        request = GoogleAuthRequest()
        payload = id_token.verify_oauth2_token(token, request, GOOGLE_CLIENT_ID)
        if payload.get("iss") not in ["accounts.google.com", "https://accounts.google.com"]:
            logger.warning("Invalid JWT issuer")
            return None
        return payload
    except ValueError as e:
        logger.error(f"Invalid Google JWT: {e}")
        return None

# Create necessary directories
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
os.makedirs(app.config.get('BACKUP_FOLDER', 'backups'), exist_ok=True)

# Database management with proper locking
db_lock = threading.Lock()

def load_db():
    """Load database from file with thread safety."""
    with db_lock:
        db_file = app.config['DB_FILE']
        if not os.path.exists(db_file):
            try:
                with open(db_file, 'w') as f:
                    json.dump([], f, indent=2)
                return []
            except IOError as e:
                logger.error(f"Failed to create database file: {e}")
                return []
        
        try:
            with open(db_file, 'r') as f:
                return json.load(f)
        except json.JSONDecodeError as e:
            logger.error(f"Database file corrupted: {e}")
            return []
        except IOError as e:
            logger.error(f"Failed to read database: {e}")
            return []


def save_db(data):
    """Save database to file with backup. Thread-safe."""
    with db_lock:
        db_file = app.config['DB_FILE']
        backup_folder = app.config.get('BACKUP_FOLDER', 'backups')
        
        # Create backup with timestamp
        if os.path.exists(db_file):
            try:
                timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
                backup_name = f"{db_file}.{timestamp}.bak"
                backup_path = os.path.join(backup_folder, backup_name)
                shutil.copy2(db_file, backup_path)
                
                # Clean up old backups
                max_backups = app.config.get('MAX_BACKUPS', 10)
                backups = sorted([f for f in os.listdir(backup_folder) if f.startswith(os.path.basename(db_file))])
                if len(backups) > max_backups:
                    for old_backup in backups[:-max_backups]:
                        try:
                            os.remove(os.path.join(backup_folder, old_backup))
                        except OSError as e:
                            logger.error(f"Failed to remove old backup {old_backup}: {e}")
            except (IOError, OSError) as e:
                logger.error(f"Failed to create database backup: {e}")
        
        # Write new database
        try:
            with open(db_file, 'w') as f:
                json.dump(data, f, indent=2)
        except IOError as e:
            logger.error(f"Failed to save database: {e}")
            raise


# ----- User Registry (users.json) -----

users_lock = threading.Lock()

def load_users():
    """Load users from file with thread safety."""
    with users_lock:
        users_file = app.config['USERS_FILE']
        if not os.path.exists(users_file):
            return {}
        try:
            with open(users_file, 'r') as f:
                return json.load(f)
        except (json.JSONDecodeError, IOError) as e:
            logger.error(f"Failed to load users file: {e}")
            return {}


def save_users(users):
    """Save users to file with thread safety."""
    with users_lock:
        users_file = app.config['USERS_FILE']
        try:
            with open(users_file, 'w') as f:
                json.dump(users, f, indent=2)
        except IOError as e:
            logger.error(f"Failed to save users: {e}")
            raise


def upsert_user(email, name, picture):
    """Create or update a user entry; returns the user dict."""
    now = utc_timestamp()
    email_lower = email.lower()
    result = [None]

    def modifier(users):
        if email_lower in users:
            users[email_lower]['name'] = name
            users[email_lower]['picture'] = picture
            users[email_lower]['lastSeen'] = now
        else:
            users[email_lower] = {
                'email': email_lower,
                'name': name,
                'picture': picture,
                'firstSeen': now,
                'lastSeen': now,
                'banned': False,
                'bannedReason': ''
            }
        result[0] = users[email_lower]
        return result[0]

    modify_users(modifier)
    return result[0]


def utc_timestamp():
    """Return current UTC timestamp in ISO format."""
    return datetime.datetime.now(datetime.UTC).isoformat().replace("+00:00", "Z")


def verify_token():
    """Verify admin bearer token from Authorization header."""
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return None
    
    token = auth_header.split(" ", 1)[1]
    try:
        data = serializer.loads(token, max_age=86400)  # Token valid for 24 hours
        return data
    except SignatureExpired:
        logger.warning("Token expired")
        return None
    except Exception as e:
        logger.error(f"Token verification failed: {e}")
        return None


def log_admin_activity(action, target_id, details=""):
    """Log admin actions for audit trail."""
    admin_data = verify_token()
    admin_email = admin_data.get("email") if (admin_data and isinstance(admin_data, dict)) else "Unknown Admin"
    ip_address = request.remote_addr
    timestamp = utc_timestamp()
    
    log_entry = f"[{timestamp}] IP: {ip_address} | Admin: {admin_email} | Action: {action} | Target ID: {target_id} | Details: {details}\n"
    
    log_file = app.config.get("ADMIN_ACTIVITY_LOG", "admin_activity.log")
    try:
        with open(log_file, "a") as f:
            f.write(log_entry)
    except IOError as e:
        logger.error(f"Failed to write admin activity log: {e}")


def send_telegram(message):
    """Send a message via Telegram bot. Returns True on success."""
    token = app.config.get('TELEGRAM_BOT_TOKEN')
    chat_id = app.config.get('TELEGRAM_CHAT_ID')
    if not token or not chat_id:
        return False
    try:
        url = f"https://api.telegram.org/bot{token}/sendMessage"
        payload = {"chat_id": chat_id, "text": message, "parse_mode": "HTML"}
        resp = requests.post(url, json=payload, timeout=10)
        return resp.ok
    except Exception as e:
        logger.error(f"Telegram send failed: {e}")
        return False


def require_admin(f):
    """Decorator to require admin authentication."""
    @wraps(f)
    def decorated(*args, **kwargs):
        admin_data = verify_token()
        if not admin_data:
            return jsonify({"error": "Unauthorized"}), 401
        return f(*args, **kwargs)
    return decorated


def validate_file_size(file):
    """Validate uploaded file size by checking stream length."""
    max_size = app.config.get('MAX_CONTENT_LENGTH', 100 * 1024 * 1024)
    if not file:
        return False
    try:
        file.seek(0, 2)
        size = file.tell()
        file.seek(0)
        return size <= max_size
    except Exception:
        return True


def sanitize_filename(filename):
    """Sanitize filename to prevent directory traversal."""
    # Remove any path separators and parent directory references
    filename = os.path.basename(filename)
    # Allow only safe characters
    filename = re.sub(r'[^a-zA-Z0-9._-]', '_', filename)
    return filename


# Simple MIME validation by magic bytes (no external dependency)
MIME_SIGNATURES = {
    b'%PDF': 'application/pdf',
    b'\x89PNG\r\n\x1a\n': 'image/png',
    b'\xff\xd8\xff': 'image/jpeg',
    b'PK\x03\x04': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

def validate_file_mime(file):
    """Check file content matches expected MIME type by reading magic bytes."""
    try:
        header = file.read(16)
        file.seek(0)
        ext = file.filename.rsplit('.', 1)[-1].lower() if '.' in file.filename else ''
        expected_ext_to_mime = {
            'pdf': b'\x25\x50\x44\x46',
            'png': b'\x89\x50\x4e\x47',
            'jpg': b'\xff\xd8\xff',
            'jpeg': b'\xff\xd8\xff',
            'doc': b'\xd0\xcf\x11\xe0',
            'docx': b'\x50\x4b\x03\x04',
        }
        expected = expected_ext_to_mime.get(ext)
        if expected and not header.startswith(expected):
            logger.warning(f"MIME mismatch for {file.filename}: expected {ext}, got header {header[:8].hex()}")
            return False
        return True
    except Exception:
        return True


def modify_db(modifier_fn):
    """Atomically load, modify via callback, and save db.json within a single lock."""
    with db_lock:
        db_file = app.config['DB_FILE']
        if not os.path.exists(db_file):
            try:
                with open(db_file, 'w') as f:
                    json.dump([], f, indent=2)
                db = []
            except IOError as e:
                logger.error(f"Failed to create database file: {e}")
                db = []
        else:
            try:
                with open(db_file, 'r') as f:
                    db = json.load(f)
            except json.JSONDecodeError as e:
                logger.error(f"Database file corrupted: {e}")
                db = []
            except IOError as e:
                logger.error(f"Failed to read database: {e}")
                db = []

        result = modifier_fn(db)

        if os.path.exists(db_file):
            try:
                timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
                backup_name = f"{os.path.basename(db_file)}.{timestamp}.bak"
                backup_path = os.path.join(app.config.get('BACKUP_FOLDER', 'backups'), backup_name)
                shutil.copy2(db_file, backup_path)
                max_backups = app.config.get('MAX_BACKUPS', 10)
                backups = sorted([f for f in os.listdir(app.config.get('BACKUP_FOLDER', 'backups')) if f.startswith(os.path.basename(db_file))])
                if len(backups) > max_backups:
                    for old_backup in backups[:-max_backups]:
                        try:
                            os.remove(os.path.join(app.config.get('BACKUP_FOLDER', 'backups'), old_backup))
                        except OSError:
                            pass
            except (IOError, OSError) as e:
                logger.error(f"Failed to create database backup: {e}")

        try:
            with open(db_file, 'w') as f:
                json.dump(db, f, indent=2)
        except IOError as e:
            logger.error(f"Failed to save database: {e}")
            raise

        return result


def modify_users(modifier_fn):
    """Atomically load, modify via callback, and save users.json within a single lock."""
    with users_lock:
        users_file = app.config['USERS_FILE']
        if not os.path.exists(users_file):
            users = {}
        else:
            try:
                with open(users_file, 'r') as f:
                    users = json.load(f)
            except (json.JSONDecodeError, IOError) as e:
                logger.error(f"Failed to load users file: {e}")
                users = {}

        result = modifier_fn(users)

        try:
            with open(users_file, 'w') as f:
                json.dump(users, f, indent=2)
        except IOError as e:
            logger.error(f"Failed to save users: {e}")
            raise

        return result


def safe_serve_upload(filename):
    """Safely serve uploaded file without path traversal."""
    filename = sanitize_filename(filename)
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    
    # Verify the resolved path is within UPLOAD_FOLDER
    upload_dir = os.path.abspath(app.config['UPLOAD_FOLDER'])
    resolved_path = os.path.abspath(filepath)
    
    if not resolved_path.startswith(upload_dir):
        logger.warning(f"Path traversal attempt detected: {filepath}")
        return None
    
    if not os.path.exists(resolved_path):
        return None
    
    return resolved_path


@app.errorhandler(413)
def request_entity_too_large(e):
    """Handle file too large errors."""
    return jsonify({"error": "File too large. Maximum allowed upload size is 100 MB."}), 413


# =====================================================================
# API Endpoints
# =====================================================================

@app.route('/api/config', methods=['GET'])
def get_config():
    return jsonify({
        "public_access": app.config.get('PUBLIC_ACCESS', False),
        "google_client_id": GOOGLE_CLIENT_ID
    })

@app.route('/api/auth/verify', methods=['POST'])
def auth_verify():
    """Verify Google OAuth2 token and authenticate user."""
    data = request.get_json() or {}
    credential = data.get("credential")
    
    if not credential:
        return jsonify({"error": "No credential provided"}), 400
    
    payload = verify_google_jwt(credential)
    if not payload:
        return jsonify({"error": "Invalid credential"}), 400
    
    email = (payload.get("email", "")).lower()
    name = payload.get("name", "")
    picture = payload.get("picture", "")
    
    if not email:
        return jsonify({"error": "No email in token"}), 400
    
    # When public access is on, skip domain check
    public_access = app.config.get('PUBLIC_ACCESS', False)
    if not public_access:
        allowed_domains = [
            "@ais.du.ac.bd",
            "@fin.du.ac.bd",
            "@mkt.du.ac.bd",
            "@mgt.du.ac.bd",
            "@mis.du.ac.bd",
            "@ib.du.ac.bd",
            "@thm.du.ac.bd",
            "@bni.du.ac.bd",
            "@osl.du.ac.bd"
        ]
        
        is_student = any(email.endswith(domain) for domain in allowed_domains)
    else:
        is_student = True  # public mode: everyone is allowed
    
    # Check if user is admin
    admin_emails = [e.lower() for e in app.config.get("ADMIN_EMAILS", [])]
    is_admin = email in admin_emails
    
    if not is_student and not is_admin:
        return jsonify({
            "error": f"Access Denied: {email} is not authorized. Please use your official university email (name@dept.du.ac.bd)."
        }), 403
    
    # Track user in registry and check ban
    user_record = upsert_user(email, name, picture)
    if user_record.get('banned') and not is_admin:
        reason = user_record.get('bannedReason', 'No reason given.')
        return jsonify({
            "error": f"Your account has been suspended by an administrator. Reason: {reason}"
        }), 403
    
    admin_token = None
    if is_admin:
        admin_token = serializer.dumps({"role": "admin", "email": email})
    
    return jsonify({
        "success": True,
        "email": email,
        "name": name,
        "picture": picture,
        "isAdmin": is_admin,
        "adminToken": admin_token
    })


@app.route('/api/submit', methods=['POST'])
@rate_limit(max_requests=10, window_seconds=3600)
def submit_paper():
    """Submit a new question paper for approval."""
    uploader_name = request.form.get("uploaderName", "Anonymous").strip()
    subject = request.form.get("subject")
    year = request.form.get("year")
    course_code = request.form.get("courseCode")
    course_title = request.form.get("courseTitle")
    semester = request.form.get("semester")
    exam_type = request.form.get("examType")
    
    if not all([subject, year, course_code, course_title, semester, exam_type]):
        return jsonify({"error": "Missing metadata fields"}), 400
    
    if 'file' not in request.files:
        return jsonify({"error": "No file uploaded"}), 400
    
    file = request.files['file']
    if file.filename == '':
        return jsonify({"error": "No file selected"}), 400
    
    # Validate file size
    if not validate_file_size(file):
        return jsonify({"error": "File too large. Maximum size is 100 MB."}), 413
    
    # Validate file extension
    ALLOWED_EXTENSIONS = {'pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg'}
    ext = file.filename.rsplit('.', 1)[-1].lower() if '.' in file.filename else ''
    if ext not in ALLOWED_EXTENSIONS:
        return jsonify({
            "error": "Invalid file type. Allowed: PDF, DOC, DOCX, PNG, JPG, JPEG"
        }), 400
    
    # Validate file content (magic bytes)
    if not validate_file_mime(file):
        return jsonify({"error": "File content does not match its extension. Please upload a valid file."}), 400
    
    # Sanitize and save file
    original_name = file.filename
    clean_name = sanitize_filename(original_name)
    timestamp = int(time.time() * 1000)
    filename_on_disk = f"{timestamp}_{clean_name}"
    
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename_on_disk)
    try:
        file.save(filepath)
        file_size = os.path.getsize(filepath)
    except (IOError, OSError) as e:
        logger.error(f"Failed to save file: {e}")
        return jsonify({"error": "Failed to save file"}), 500
    
    new_paper = {
        "id": f"paper_{timestamp}_{uuid.uuid4().hex[:6]}",
        "subject": subject,
        "courseCode": course_code.strip().upper(),
        "courseTitle": course_title.strip(),
        "year": year,
        "semester": semester,
        "examType": exam_type,
        "uploaderName": uploader_name or "Anonymous",
        "fileName": original_name,
        "fileSize": file_size,
        "fileType": file.content_type or "application/octet-stream",
        "fileUrl": f"/uploads/{filename_on_disk}",
        "storagePath": filename_on_disk,
        "status": "pending",
        "downloads": 0,
        "createdAt": utc_timestamp()
    }
    
    try:
        modify_db(lambda db: db.append(new_paper))
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        try:
            os.remove(filepath)
        except OSError:
            pass
        return jsonify({"error": "Failed to process submission"}), 500
    
    # Send Telegram notification
    send_telegram(
        f"📄 <b>New Paper Submission</b> (Pending)\n"
        f"<b>Course:</b> {new_paper['courseCode']} - {new_paper['courseTitle']}\n"
        f"<b>Subject:</b> {new_paper['subject']}\n"
        f"<b>Semester:</b> {new_paper['semester']} - {new_paper['examType']}\n"
        f"<b>Year:</b> {new_paper['year']}\n"
        f"<b>Uploaded by:</b> {new_paper['uploaderName']}\n"
        f"<b>File:</b> {new_paper['fileName']} ({new_paper['fileSize'] / 1024:.1f} KB)"
    )

    return jsonify(new_paper), 201


@app.route('/api/papers', methods=['GET'])
def get_approved_papers():
    """Get all approved question papers."""
    db = load_db()
    approved = [p for p in db if p.get("status") == "approved"]
    approved.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
    return jsonify(approved)


@app.route('/api/admin/pending', methods=['GET'])
@require_admin
def get_pending_papers():
    """Get all pending submissions and large file requests."""
    db = load_db()
    pending = [p for p in db if p.get("status") in ("pending", "large_file_request")]
    pending.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
    return jsonify(pending)


@app.route('/api/admin/approve/<id>', methods=['POST'])
@require_admin
def approve_paper(id):
    """Approve a pending paper submission."""
    def modifier(db):
        for p in db:
            if p.get("id") == id:
                p["status"] = "approved"
                p["approvedAt"] = utc_timestamp()
                return p
        return None

    try:
        paper = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to save approval"}), 500

    if not paper:
        return jsonify({"error": "Paper not found"}), 404

    log_admin_activity(
        "APPROVE", id,
        f"Paper: {paper.get('courseCode')} - {paper.get('courseTitle')} ({paper.get('semester')} - {paper.get('examType')})"
    )

    send_telegram(
        f"✅ <b>Paper Approved</b>\n"
        f"<b>Course:</b> {paper['courseCode']} - {paper['courseTitle']}\n"
        f"<b>Subject:</b> {paper.get('subject', 'N/A')}\n"
        f"<b>Semester:</b> {paper['semester']} - {paper['examType']}\n"
        f"<b>Year:</b> {paper['year']}\n"
        f"<b>Uploaded by:</b> {paper.get('uploaderName', 'Anonymous')}\n"
        f"<b>Downloads:</b> {paper.get('downloads', 0)}"
    )

    return jsonify({"success": True, "paper": paper})


@app.route('/api/admin/delete/<id>', methods=['DELETE'])
@require_admin
def delete_paper(id):
    """Delete a paper and its associated file."""
    storage_path = [None]
    paper_info = [None]

    def modifier(db):
        for i, p in enumerate(db):
            if p.get("id") == id:
                storage_path[0] = p.get("storagePath")
                paper_info[0] = p
                db.pop(i)
                return True
        return False

    try:
        deleted = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to delete paper from database"}), 500

    if not deleted:
        return jsonify({"error": "Paper not found"}), 404

    log_admin_activity(
        "DELETE", id,
        f"Paper: {paper_info[0].get('courseCode')} - {paper_info[0].get('courseTitle')} ({paper_info[0].get('semester')} - {paper_info[0].get('examType')})"
    )

    if storage_path[0]:
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], storage_path[0])
        upload_dir = os.path.abspath(app.config['UPLOAD_FOLDER'])
        resolved_path = os.path.abspath(filepath)
        if resolved_path.startswith(upload_dir) and os.path.exists(resolved_path):
            try:
                os.remove(resolved_path)
            except OSError as e:
                logger.error(f"Failed to delete file {resolved_path}: {e}")

    return jsonify({"success": True})


@app.route('/api/admin/edit/<id>', methods=['POST'])
@require_admin
def edit_paper(id):
    """Edit paper metadata."""
    data = request.get_json() or {}
    subject = data.get("subject")
    course_code = data.get("courseCode")
    course_title = data.get("courseTitle")
    year = data.get("year")
    semester = data.get("semester")
    exam_type = data.get("examType")
    
    if not all([subject, course_code, course_title, year, semester, exam_type]):
        return jsonify({"error": "Missing metadata fields"}), 400
    
    old_details = [None]
    new_details = [None]

    def modifier(db):
        for p in db:
            if p.get("id") == id:
                old_details[0] = f"subject={p.get('subject')}, courseCode={p.get('courseCode')}, courseTitle={p.get('courseTitle')}, year={p.get('year')}, semester={p.get('semester')}, examType={p.get('examType')}"
                p["subject"] = subject
                p["courseCode"] = course_code.strip().upper()
                p["courseTitle"] = course_title.strip()
                p["year"] = year
                p["semester"] = semester
                p["examType"] = exam_type
                new_details[0] = f"subject={subject}, courseCode={p['courseCode']}, courseTitle={p['courseTitle']}, year={year}, semester={semester}, examType={exam_type}"
                return p
        return None

    try:
        paper = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to save changes"}), 500

    if not paper:
        return jsonify({"error": "Paper not found"}), 404

    log_admin_activity("EDIT", id, f"Old: [{old_details[0]}] -> New: [{new_details[0]}]")
    return jsonify({"success": True, "paper": paper})


@app.route('/api/admin/bulk-approve', methods=['POST'])
@require_admin
def bulk_approve():
    """Bulk approve pending papers."""
    data = request.get_json() or {}
    ids = data.get("ids", [])
    
    if not ids:
        return jsonify({"error": "No paper IDs provided"}), 400

    def modifier(db):
        count = 0
        for p in db:
            if p.get("id") in ids and p.get("status") == "pending":
                p["status"] = "approved"
                p["approvedAt"] = utc_timestamp()
                count += 1
        return count

    try:
        approved_count = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to save approvals"}), 500

    if approved_count > 0:
        log_admin_activity("BULK_APPROVE", ", ".join(ids), f"Approved count: {approved_count}")
    
    return jsonify({"success": True, "count": approved_count})


@app.route('/api/admin/bulk-delete', methods=['POST'])
@require_admin
def bulk_delete():
    """Bulk delete papers and their files."""
    data = request.get_json() or {}
    ids = data.get("ids", [])
    
    if not ids:
        return jsonify({"error": "No paper IDs provided"}), 400

    files_to_delete = []
    initial_len = [0]

    def modifier(db):
        initial_len[0] = len(db)
        new_db = []
        for p in db:
            if p.get("id") in ids:
                sp = p.get("storagePath")
                if sp:
                    files_to_delete.append(sp)
            else:
                new_db.append(p)
        db[:] = new_db
        return initial_len[0] - len(new_db)

    try:
        deleted = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to delete papers"}), 500

    log_admin_activity("BULK_DELETE", ", ".join(ids), f"Deleted count: {len(files_to_delete)}")

    upload_dir = os.path.abspath(app.config['UPLOAD_FOLDER'])
    for storage_path in files_to_delete:
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], storage_path)
        resolved_path = os.path.abspath(filepath)
        if not resolved_path.startswith(upload_dir):
            continue
        if os.path.exists(resolved_path):
            try:
                os.remove(resolved_path)
            except OSError as e:
                logger.error(f"Failed to delete file {resolved_path}: {e}")

    return jsonify({"success": True, "deleted": deleted})


@app.route('/api/papers/download/<id>', methods=['POST'])
@rate_limit(max_requests=30, window_seconds=3600)
def increment_download(id):
    """Increment download counter for a paper."""
    def modifier(db):
        for p in db:
            if p.get("id") == id:
                p["downloads"] = p.get("downloads", 0) + 1
                return p["downloads"]
        return None

    try:
        count = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to update download count"}), 500

    if count is None:
        return jsonify({"error": "Paper not found"}), 404
    return jsonify({"success": True, "downloads": count})


# =====================================================================
# Comments
# =====================================================================

@app.route('/api/papers/<id>/comments', methods=['GET'])
def get_comments(id):
    """Get all comments for a paper."""
    db = load_db()
    for paper in db:
        if paper.get('id') == id:
            return jsonify(paper.get('comments', []))
    return jsonify({'error': 'Paper not found'}), 404


@app.route('/api/papers/<id>/comments', methods=['POST'])
@rate_limit(max_requests=5, window_seconds=3600)
def post_comment(id):
    """Post a comment on a paper."""
    data = request.get_json() or {}
    text = (data.get('text') or '').strip()
    
    if not text:
        return jsonify({'error': 'Comment cannot be empty'}), 400
    
    if len(text) > 1000:
        return jsonify({'error': 'Comment too long (max 1000 characters)'}), 400
    
    author_name = (data.get('authorName') or 'Anonymous').strip()
    author_email = (data.get('authorEmail') or '').strip().lower()
    author_picture = (data.get('authorPicture') or '').strip()

    comment = {
        'id': uuid.uuid4().hex[:8],
        'text': text,
        'authorName': author_name,
        'authorEmail': author_email,
        'authorPicture': author_picture,
        'createdAt': utc_timestamp()
    }

    def modifier(db):
        for p in db:
            if p.get('id') == id:
                p.setdefault('comments', []).append(comment)
                return p
        return None

    try:
        paper = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({'error': 'Failed to save comment'}), 500

    if not paper:
        return jsonify({'error': 'Paper not found'}), 404

    return jsonify({'success': True, 'comment': comment}), 201


@app.route('/api/admin/papers/<paper_id>/comments/<comment_id>', methods=['DELETE'])
@require_admin
def delete_comment(paper_id, comment_id):
    """Delete a comment (admin only)."""
    def modifier(db):
        for p in db:
            if p.get('id') == paper_id:
                comments = p.get('comments', [])
                new_comments = [c for c in comments if c.get('id') != comment_id]
                if len(new_comments) == len(comments):
                    return False
                p['comments'] = new_comments
                return True
        return False

    try:
        found = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({'error': 'Failed to delete comment'}), 500

    if not found:
        return jsonify({'error': 'Comment not found'}), 404

    log_admin_activity('DELETE_COMMENT', paper_id, f'Comment ID: {comment_id}')
    return jsonify({'success': True})


@app.route('/api/papers/suggest-correction/<id>', methods=['POST'])
@rate_limit(max_requests=3, window_seconds=3600)
def suggest_correction(id):
    """Suggest a correction for a paper."""
    data = request.get_json() or {}
    text = data.get("correctionText", "").strip()
    reporter_name = (data.get("reporterName", "Anonymous")).strip()
    reporter_email = (data.get("reporterEmail", "")).strip().lower()
    
    if not text:
        return jsonify({"error": "Correction details cannot be empty"}), 400
    
    if len(text) > 2000:
        return jsonify({"error": "Correction text too long (max 2000 characters)"}), 400

    suggestion = {
        "id": uuid.uuid4().hex[:6],
        "text": text,
        "reporterName": reporter_name,
        "reporterEmail": reporter_email,
        "createdAt": utc_timestamp()
    }

    found_paper = [None]

    def modifier(db):
        for p in db:
            if p.get("id") == id:
                p.setdefault("suggestions", []).append(suggestion)
                found_paper[0] = p
                return True
        return False

    try:
        success = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to save suggestion"}), 500

    if not success:
        return jsonify({"error": "Paper not found"}), 404

    paper = found_paper[0]
    reporter_line = f"<b>Reporter:</b> {reporter_name}" + (f" ({reporter_email})" if reporter_email else "")
    send_telegram(
        f"✏️ <b>Correction Suggestion</b>\n"
        f"<b>Paper:</b> {paper.get('courseCode')} - {paper.get('courseTitle')}\n"
        f"<b>Subject:</b> {paper.get('subject', 'N/A')}\n"
        f"{reporter_line}\n"
        f"<b>Details:</b> {text[:200]}{'...' if len(text) > 200 else ''}"
    )

    return jsonify({"success": True})


@app.route('/api/admin/dismiss-suggestion/<paper_id>/<suggestion_id>', methods=['DELETE'])
@require_admin
def dismiss_suggestion(paper_id, suggestion_id):
    """Dismiss a correction suggestion (admin only)."""
    dismissed_info = [None]
    paper_info = [None]

    def modifier(db):
        for p in db:
            if p.get("id") == paper_id:
                suggestions = p.get("suggestions", [])
                dismissed = next((s for s in suggestions if s.get("id") == suggestion_id), None)
                new_suggestions = [s for s in suggestions if s.get("id") != suggestion_id]
                if len(new_suggestions) == len(suggestions):
                    return False
                p["suggestions"] = new_suggestions
                dismissed_info[0] = dismissed
                paper_info[0] = p
                return True
        return False

    try:
        found = modify_db(modifier)
    except Exception as e:
        logger.error(f"Failed to save database: {e}")
        return jsonify({"error": "Failed to dismiss suggestion"}), 500

    if not found:
        return jsonify({"error": "Suggestion not found"}), 404

    log_admin_activity("DISMISS_SUGGESTION", paper_id, f"Suggestion ID: {suggestion_id}")

    if dismissed_info[0] and paper_info[0]:
        send_telegram(
            f"🗑️ <b>Suggestion Dismissed</b>\n"
            f"<b>Paper:</b> {paper_info[0].get('courseCode')} - {paper_info[0].get('courseTitle')}\n"
            f"<b>Reporter:</b> {dismissed_info[0].get('reporterName', 'Anonymous')}\n"
            f"<b>Details:</b> {(dismissed_info[0].get('text') or '')[:200]}"
        )

    return jsonify({"success": True})


# ----- User Management (Admin) -----

@app.route('/api/admin/users', methods=['GET'])
@require_admin
def list_users():
    """List all registered users (admin only)."""
    users = load_users()
    return jsonify(list(users.values()))


@app.route('/api/admin/users/<path:email>/ban', methods=['POST'])
@require_admin
def ban_user(email):
    """Ban a user (admin only)."""
    email = email.lower()
    data = request.get_json() or {}
    reason = data.get("reason", "Banned by administrator.").strip()

    admin_emails = [e.lower() for e in app.config.get("ADMIN_EMAILS", [])]
    if email in admin_emails:
        return jsonify({"error": "Cannot ban an administrator account."}), 403

    def modifier(users):
        if email not in users:
            return False
        users[email]['banned'] = True
        users[email]['bannedReason'] = reason
        return True

    try:
        found = modify_users(modifier)
    except Exception as e:
        logger.error(f"Failed to save users: {e}")
        return jsonify({"error": "Failed to ban user"}), 500

    if not found:
        return jsonify({"error": "User not found"}), 404

    log_admin_activity("BAN_USER", email, f"Reason: {reason}")
    return jsonify({"success": True})


@app.route('/api/admin/users/<path:email>/unban', methods=['POST'])
@require_admin
def unban_user(email):
    """Unban a user (admin only)."""
    email = email.lower()

    def modifier(users):
        if email not in users:
            return False
        users[email]['banned'] = False
        users[email]['bannedReason'] = ''
        return True

    try:
        found = modify_users(modifier)
    except Exception as e:
        logger.error(f"Failed to save users: {e}")
        return jsonify({"error": "Failed to unban user"}), 500

    if not found:
        return jsonify({"error": "User not found"}), 404

    log_admin_activity("UNBAN_USER", email, "")
    return jsonify({"success": True})


@app.route('/api/admin/logs', methods=['GET'])
@require_admin
def get_admin_logs():
    """Get admin activity logs (admin only)."""
    log_file = app.config.get("ADMIN_ACTIVITY_LOG", "admin_activity.log")
    if not os.path.exists(log_file):
        return jsonify([])
    
    try:
        with open(log_file, "r") as f:
            lines = f.readlines()
        
        parsed_logs = []
        for line in reversed(lines[-50:]):
            line = line.strip()
            if not line:
                continue
            
            parts = line.split(" | ")
            if len(parts) >= 5:
                ts_part = parts[0][1:-1] if parts[0].startswith("[") else parts[0]
                ip = parts[1].replace("IP: ", "")
                admin = parts[2].replace("Admin: ", "")
                action = parts[3].replace("Action: ", "")
                target = parts[4].replace("Target ID: ", "")
                details = " | ".join(parts[5:]).replace("Details: ", "") if len(parts) > 5 else ""
                
                parsed_logs.append({
                    "timestamp": ts_part,
                    "ip": ip,
                    "admin": admin,
                    "action": action,
                    "targetId": target,
                    "details": details
                })
        
        return jsonify(parsed_logs)
    except (IOError, ValueError) as e:
        logger.error(f"Failed to read activity logs: {e}")
        return jsonify({"error": "Failed to read logs"}), 500


@app.route('/api/request-large-file', methods=['POST'])
@rate_limit(max_requests=10, window_seconds=3600)
def request_large_file():
    """Student notifies admin about a large file they cannot upload directly."""
    data = request.get_json() or {}
    file_name = data.get("fileName", "").strip()
    file_size = data.get("fileSize", 0)
    subject = data.get("subject", "").strip()
    course_code = data.get("courseCode", "").strip()
    course_title = data.get("courseTitle", "").strip()
    contact_info = data.get("contactInfo", "").strip()
    notes = data.get("notes", "").strip()
    
    if not file_name:
        return jsonify({"error": "Please provide the file name."}), 400
    
    if file_size <= 0:
        return jsonify({"error": "Please provide a valid file size."}), 400
    
    # Capture submitter info from Google JWT if present
    submitted_by = ""
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        try:
            payload = verify_google_jwt(auth_header.split(" ", 1)[1])
            if payload:
                submitted_by = payload.get("email", "").lower()
        except Exception:
            pass
    
    timestamp = int(time.time() * 1000)
    record = {
        "id": f"lfreq_{timestamp}_{uuid.uuid4().hex[:6]}",
        "type": "large_file_request",
        "status": "large_file_request",
        "fileName": file_name,
        "fileSize": file_size,
        "subject": subject,
        "courseCode": course_code.upper(),
        "courseTitle": course_title,
        "contactInfo": contact_info,
        "notes": notes,
        "submittedBy": submitted_by,
        "createdAt": utc_timestamp()
    }
    
    modify_db(lambda db: db.append(record))
    
    send_telegram(
        f"📁 <b>Large File Request</b>\n"
        f"<b>Course:</b> {record['courseCode']} - {record['courseTitle']}\n"
        f"<b>Subject:</b> {record['subject']}\n"
        f"<b>File:</b> {record['fileName']} ({record['fileSize'] / 1024 / 1024:.1f} MB)\n"
        f"<b>Contact:</b> {record['contactInfo']}\n"
        f"<b>Notes:</b> {record['notes'][:200]}{'...' if len(record['notes']) > 200 else ''}"
    )

    return jsonify({"success": True}), 201


@app.after_request
def add_header(response):
    """Add security and caching headers."""
    path = request.path
    
    # Security headers
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-XSS-Protection'] = '1; mode=block'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()'
    if path.startswith('/uploads/'):
        response.headers['X-Frame-Options'] = 'SAMEORIGIN'
    else:
        response.headers['X-Frame-Options'] = 'DENY'
        response.headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self' https://accounts.google.com https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://accounts.google.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; frame-src 'self' https://accounts.google.com; img-src 'self' data: https:; connect-src 'self'; object-src 'none'"
    
    # Caching headers
    if path.startswith('/css/') or path.startswith('/js/'):
        response.cache_control.max_age = 31536000
        response.cache_control.public = True
    elif path.startswith('/uploads/'):
        response.cache_control.max_age = 604800
        response.cache_control.public = True
    
    return response


# =====================================================================
# Telegram Setup Endpoints
# =====================================================================

@app.route('/api/telegram/status', methods=['GET'])
@require_admin
def telegram_status():
    """Check Telegram bot configuration."""
    token = app.config.get('TELEGRAM_BOT_TOKEN', '')
    chat_id = app.config.get('TELEGRAM_CHAT_ID', '')
    if not token:
        return jsonify({"configured": False, "error": "TELEGRAM_BOT_TOKEN not set"})
    try:
        url = f"https://api.telegram.org/bot{token}/getMe"
        resp = requests.get(url, timeout=10)
        if not resp.ok:
            return jsonify({"configured": False, "error": "Invalid bot token"})
        bot_info = resp.json().get("result", {})
        return jsonify({
            "configured": True,
            "chat_id_set": bool(chat_id),
            "bot": bot_info.get("username"),
            "bot_name": bot_info.get("first_name")
        })
    except Exception as e:
        return jsonify({"configured": False, "error": str(e)})


@app.route('/api/telegram/updates', methods=['GET'])
@require_admin
def telegram_updates():
    """Fetch recent updates to discover your chat ID."""
    token = app.config.get('TELEGRAM_BOT_TOKEN', '')
    if not token:
        return jsonify({"error": "TELEGRAM_BOT_TOKEN not set"}), 400
    try:
        url = f"https://api.telegram.org/bot{token}/getUpdates"
        resp = requests.get(url, timeout=10)
        if not resp.ok:
            return jsonify({"error": "Failed to fetch updates"}), 500
        data = resp.json()
        chats = []
        for update in data.get("result", []):
            msg = update.get("message", {}) or update.get("channel_post", {})
            chat = msg.get("chat", {})
            if chat and chat.get("id"):
                entry = {
                    "update_id": update["update_id"],
                    "chat_id": chat["id"],
                    "chat_type": chat.get("type"),
                    "title": chat.get("title") or chat.get("first_name", ""),
                    "text": (msg.get("text") or "")[:100]
                }
                if entry not in chats:
                    chats.append(entry)
        return jsonify({"chats": chats})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# =====================================================================
# Static File Handlers
# =====================================================================

@app.route('/uploads/<path:filename>')
def serve_upload(filename):
    """Serve uploaded files with path traversal protection."""
    safe_path = safe_serve_upload(filename)
    if not safe_path:
        return jsonify({"error": "File not found"}), 404
    
    return send_from_directory(app.config['UPLOAD_FOLDER'], os.path.basename(safe_path))


@app.route('/')
def serve_index():
    """Serve index.html."""
    return send_from_directory('.', 'index.html')


if __name__ == '__main__':
    app.run(
        host='0.0.0.0',
        port=app.config['PORT'],
        debug=app.config['FLASK_DEBUG']
    )
