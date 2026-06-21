# DU FBS Question Paper Archive

A Flask-backed archive for Dhaka University Faculty of Business Studies question papers.

## Stack

- Flask API and static file server
- JSON file storage in `db.json`
- Uploaded files stored in `uploads/`
- Frontend in `index.html`, `css/styles.css`, and `js/app.js`
- All config via `.env` file (no `config.py`)

## Prerequisites

- Python 3.10+
- A virtual environment (recommended)

## Setup

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # then edit .env with your values
```

## Quick Start

```bash
cp .env.example .env
# edit .env — set SECRET_KEY and ADMIN_EMAILS
./run.sh
```

Open `http://localhost:5000`.

## Configuration

The app reads from a `.env` file (recommended) or environment variables.

```bash
# Option 1 — .env file (convenient, stays out of git)
cp .env.example .env
# edit .env with your values
./run.sh

# Option 2 — export before running
export SECRET_KEY="your-secret"
export ADMIN_EMAILS="admin@du.ac.bd"
./run.sh
```

### Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `SECRET_KEY` | Yes | — | Secret for signing auth tokens. Generate: `python3 -c "import secrets; print(secrets.token_hex(32))"` |
| `ADMIN_EMAILS` | Yes | — | Comma-separated admin emails |
| `UPLOAD_FOLDER` | No | `uploads` | Directory for uploaded files |
| `DB_FILE` | No | `db.json` | Database file path |
| `BACKUP_FOLDER` | No | `backups` | Directory for database backups |
| `MAX_BACKUPS` | No | `10` | Max backups to keep |
| `USERS_FILE` | No | `users.json` | User registry file |
| `ADMIN_ACTIVITY_LOG` | No | `admin_activity.log` | Admin audit log |
| `FLASK_DEBUG` | No | `0` | Set to `1` for debug mode |
| `RATE_LIMIT_ENABLED` | No | `true` | Enable/disable rate limiting |

## API

Public:

- `GET /api/papers`
- `POST /api/submit`
- `GET /api/papers/<id>/comments`
- `POST /api/papers/<id>/comments`
- `POST /api/papers/download/<id>`
- `POST /api/papers/suggest-correction/<id>`
- `POST /api/request-large-file`

Admin:

- `POST /api/auth/verify`
- `GET /api/admin/pending`
- `POST /api/admin/approve/<id>`
- `DELETE /api/admin/delete/<id>`
- `POST /api/admin/edit/<id>`
- `POST /api/admin/bulk-approve`
- `POST /api/admin/bulk-delete`
- `DELETE /api/admin/papers/<paper_id>/comments/<comment_id>`
- `DELETE /api/admin/dismiss-suggestion/<paper_id>/<suggestion_id>`
- `GET /api/admin/users`
- `POST /api/admin/users/<email>/ban`
- `POST /api/admin/users/<email>/unban`
- `GET /api/admin/logs`

Admin requests require:

```text
Authorization: Bearer <token>
```
