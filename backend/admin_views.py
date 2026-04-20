"""HTML templates for the SafeDrive admin dashboard."""

# ---------------------------------------------------------------------------
# Shared snippets
# ---------------------------------------------------------------------------

_SVG_SHIELD = (
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" '
    'stroke="#67e8f9" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
    '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'
    "</svg>"
)

_SVG_EYE = (
    '<svg id="eye-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" '
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>'
    '<circle cx="12" cy="12" r="3"/>'
    "</svg>"
)

_SVG_WARN = (
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" '
    'stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">'
    "<circle cx=\"12\" cy=\"12\" r=\"10\"/>"
    '<line x1="12" y1="8" x2="12" y2="12"/>'
    '<line x1="12" y1="16" x2="12.01" y2="16"/>'
    "</svg>"
)

# ---------------------------------------------------------------------------
# Login page
# ---------------------------------------------------------------------------

LOGIN_TEMPLATE = (
    """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SafeDrive — Admin Portal</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', system-ui, sans-serif;
      background: #0f172a;
      color: #e2e8f0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background-image: radial-gradient(rgba(148,163,184,0.04) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    .wrap { width: 100%; max-width: 400px; padding: 24px; }
    .card {
      background: #1e293b;
      border: 1px solid rgba(148,163,184,0.1);
      border-radius: 16px;
      padding: 40px 36px 36px;
      box-shadow: 0 24px 48px rgba(0,0,0,0.5);
    }
    .brand-icon {
      width: 54px; height: 54px;
      background: rgba(8,145,178,0.12);
      border: 1px solid rgba(8,145,178,0.22);
      border-radius: 14px;
      display: flex; align-items: center; justify-content: center;
      margin: 0 auto 20px;
    }
    h1 { font-size: 22px; font-weight: 800; text-align: center; color: #f8fafc; }
    .tagline { color: #64748b; font-size: 13px; text-align: center; margin: 4px 0 28px; }
    .error-banner {
      background: rgba(239,68,68,0.08);
      border: 1px solid rgba(239,68,68,0.22);
      color: #fca5a5;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 13px;
      margin-bottom: 18px;
      display: flex; align-items: center; gap: 8px;
    }
    .field { margin-bottom: 18px; }
    label {
      display: block;
      font-size: 11px; font-weight: 700;
      text-transform: uppercase; letter-spacing: 0.06em;
      color: #64748b; margin-bottom: 7px;
    }
    .input-wrap { position: relative; }
    input[type="password"], input[type="text"] {
      width: 100%;
      background: rgba(15,23,42,0.8);
      border: 1px solid rgba(148,163,184,0.15);
      border-radius: 9px;
      padding: 11px 44px 11px 14px;
      color: #f8fafc; font-size: 15px;
      outline: none;
      transition: border-color 0.15s, box-shadow 0.15s;
      letter-spacing: 0.08em;
    }
    input:focus {
      border-color: rgba(8,145,178,0.55);
      box-shadow: 0 0 0 3px rgba(8,145,178,0.12);
    }
    .toggle-eye {
      position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
      background: none; border: none; cursor: pointer;
      color: #475569; padding: 2px; line-height: 0;
    }
    .toggle-eye:hover { color: #94a3b8; }
    .btn-primary {
      width: 100%;
      background: #0891b2; color: #fff;
      border: none; border-radius: 9px;
      padding: 12px; font-size: 14px; font-weight: 800;
      cursor: pointer; margin-top: 4px;
      transition: background 0.15s, box-shadow 0.15s, transform 0.1s;
      letter-spacing: 0.02em;
    }
    .btn-primary:hover { background: #0e7490; box-shadow: 0 4px 16px rgba(8,145,178,0.28); }
    .btn-primary:active { transform: scale(0.98); }
    .footer { text-align: center; margin-top: 22px; color: #475569; font-size: 12px; }
  </style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="brand-icon">"""
    + _SVG_SHIELD
    + """</div>
    <h1>SafeDrive</h1>
    <p class="tagline">Admin Portal — restricted access</p>
    {% if error %}
    <div class="error-banner">"""
    + _SVG_WARN
    + """{{ error }}</div>
    {% endif %}
    <form method="POST" action="/api/users" autocomplete="off">
      <div class="field">
        <label for="pw">Admin Password</label>
        <div class="input-wrap">
          <input type="password" id="pw" name="password"
                 autofocus required placeholder="••••••••••••">
          <button type="button" class="toggle-eye" onclick="toggleVis()">"""
    + _SVG_EYE
    + """</button>
        </div>
      </div>
      <button class="btn-primary" type="submit">Access Dashboard</button>
    </form>
  </div>
  <p class="footer">SafeDrive &copy; {{ year }} &mdash; Admin access only</p>
</div>
<script>
  function toggleVis() {
    var inp = document.getElementById('pw');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  }
</script>
</body>
</html>"""
)

# ---------------------------------------------------------------------------
# Dashboard page
# ---------------------------------------------------------------------------

DASHBOARD_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SafeDrive — Admin Dashboard</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg: #0f172a;
      --surface: #1e293b;
      --surface2: #263348;
      --border: rgba(148,163,184,0.12);
      --text: #e2e8f0;
      --muted: #94a3b8;
      --dim: #64748b;
      --accent: #0891b2;
      --accent-h: #0e7490;
      --danger: #ef4444;
      --danger-soft: rgba(239,68,68,0.08);
      --success: #22c55e;
      --warn: #f59e0b;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', system-ui, sans-serif;
      background: var(--bg); color: var(--text);
      min-height: 100vh; font-size: 14px;
    }

    /* ── Topbar ── */
    .topbar {
      position: sticky; top: 0; z-index: 50;
      background: rgba(30,41,59,0.92);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
      padding: 0 28px;
      height: 58px;
      display: flex; align-items: center; justify-content: space-between;
    }
    .topbar-left { display: flex; align-items: center; gap: 12px; }
    .brand-icon {
      width: 34px; height: 34px;
      background: rgba(8,145,178,0.15);
      border: 1px solid rgba(8,145,178,0.25);
      border-radius: 9px;
      display: flex; align-items: center; justify-content: center;
      flex-shrink: 0;
    }
    .brand-name { font-size: 16px; font-weight: 800; color: #f8fafc; }
    .brand-badge {
      font-size: 10px; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.08em;
      background: rgba(8,145,178,0.15); color: #67e8f9;
      border: 1px solid rgba(103,232,249,0.2);
      border-radius: 5px; padding: 2px 7px;
    }
    .topbar-right { display: flex; align-items: center; gap: 14px; }
    .stat-pill {
      font-size: 12px; font-weight: 700; color: var(--muted);
      background: rgba(148,163,184,0.07);
      border: 1px solid var(--border);
      border-radius: 20px; padding: 4px 12px;
    }
    .stat-pill span { color: var(--text); margin-left: 5px; }
    .btn-logout {
      font-size: 12px; font-weight: 700;
      color: var(--muted); background: none;
      border: 1px solid var(--border);
      border-radius: 7px; padding: 6px 14px;
      cursor: pointer; text-decoration: none;
      transition: color 0.15s, border-color 0.15s;
    }
    .btn-logout:hover { color: var(--text); border-color: rgba(148,163,184,0.3); }

    /* ── Main ── */
    .main { max-width: 1200px; margin: 0 auto; padding: 28px 28px 60px; }

    /* ── Stats row ── */
    .stats-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 14px;
      margin-bottom: 28px;
    }
    .stat-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px 20px;
    }
    .stat-card-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--dim); margin-bottom: 8px; }
    .stat-card-value { font-size: 30px; font-weight: 900; color: #f8fafc; line-height: 1; }
    .stat-card-sub { font-size: 12px; color: var(--dim); margin-top: 5px; }
    .stat-accent .stat-card-value { color: #67e8f9; }
    .stat-warn .stat-card-value { color: #fbbf24; }

    /* ── Section header ── */
    .section-head {
      display: flex; align-items: center; justify-content: space-between;
      gap: 16px; margin-bottom: 16px;
      flex-wrap: wrap;
    }
    .section-title { font-size: 16px; font-weight: 800; color: #f8fafc; }
    .section-count { color: var(--dim); font-weight: 600; margin-left: 6px; font-size: 14px; }
    .search-wrap { position: relative; }
    .search-wrap input {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 12px 8px 36px;
      color: var(--text); font-size: 13px;
      outline: none; width: 230px;
      transition: border-color 0.15s;
    }
    .search-wrap input:focus { border-color: rgba(8,145,178,0.5); }
    .search-wrap input::placeholder { color: var(--dim); }
    .search-icon {
      position: absolute; left: 10px; top: 50%; transform: translateY(-50%);
      color: var(--dim); pointer-events: none;
    }

    /* ── Table ── */
    .table-wrap {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    table { width: 100%; border-collapse: collapse; }
    thead th {
      padding: 11px 16px;
      font-size: 11px; font-weight: 700;
      text-transform: uppercase; letter-spacing: 0.06em;
      color: var(--dim);
      background: rgba(15,23,42,0.45);
      border-bottom: 1px solid var(--border);
      text-align: left; white-space: nowrap;
    }
    thead th:first-child { width: 38px; }
    tbody tr.user-row {
      border-bottom: 1px solid var(--border);
      transition: background 0.12s;
      cursor: default;
    }
    tbody tr.user-row:last-child { border-bottom: none; }
    tbody tr.user-row:hover { background: rgba(148,163,184,0.04); }
    tbody td {
      padding: 13px 16px;
      vertical-align: middle;
      font-size: 13px;
    }
    .expand-btn {
      background: none; border: none; cursor: pointer;
      color: var(--dim); font-size: 13px;
      padding: 4px 6px; border-radius: 5px;
      transition: color 0.12s, background 0.12s;
      line-height: 1;
    }
    .expand-btn:hover { color: var(--text); background: rgba(148,163,184,0.1); }
    .user-name { font-weight: 700; color: #f8fafc; }
    .user-email { color: var(--muted); font-size: 12px; }
    .badge {
      display: inline-block;
      font-size: 11px; font-weight: 700;
      border-radius: 5px; padding: 2px 8px;
    }
    .badge-low { background: rgba(34,197,94,0.1); color: #4ade80; border: 1px solid rgba(34,197,94,0.2); }
    .badge-medium { background: rgba(245,158,11,0.1); color: #fbbf24; border: 1px solid rgba(245,158,11,0.2); }
    .badge-high { background: rgba(239,68,68,0.1); color: #f87171; border: 1px solid rgba(239,68,68,0.2); }
    .badge-none { background: rgba(148,163,184,0.08); color: var(--dim); border: 1px solid var(--border); }
    .action-group { display: flex; gap: 7px; align-items: center; }
    .btn-edit {
      font-size: 12px; font-weight: 700;
      background: rgba(8,145,178,0.1); color: #67e8f9;
      border: 1px solid rgba(8,145,178,0.22); border-radius: 6px;
      padding: 5px 12px; cursor: pointer;
      transition: background 0.12s; white-space: nowrap;
    }
    .btn-edit:hover { background: rgba(8,145,178,0.2); }
    .btn-del {
      font-size: 12px; font-weight: 700;
      background: var(--danger-soft); color: #f87171;
      border: 1px solid rgba(239,68,68,0.2); border-radius: 6px;
      padding: 5px 12px; cursor: pointer;
      transition: background 0.12s; white-space: nowrap;
    }
    .btn-del:hover { background: rgba(239,68,68,0.14); }
    .btn-cancel-del {
      font-size: 12px; font-weight: 700;
      background: rgba(148,163,184,0.08); color: var(--muted);
      border: 1px solid var(--border); border-radius: 6px;
      padding: 5px 10px; cursor: pointer;
    }
    .btn-confirm-del {
      font-size: 12px; font-weight: 700;
      background: var(--danger); color: #fff;
      border: none; border-radius: 6px;
      padding: 5px 12px; cursor: pointer;
    }

    /* ── Expanded detail row ── */
    tr.expand-row { display: none; }
    tr.expand-row td {
      background: rgba(15,23,42,0.5);
      border-bottom: 1px solid var(--border);
      padding: 0;
    }
    .expand-content { padding: 18px 20px 20px 54px; }
    .expand-meta { display: flex; gap: 28px; margin-bottom: 16px; flex-wrap: wrap; }
    .meta-item { }
    .meta-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--dim); margin-bottom: 3px; }
    .meta-value { font-size: 13px; color: var(--text); }

    .trips-section { }
    .trips-title {
      font-size: 12px; font-weight: 700;
      text-transform: uppercase; letter-spacing: 0.06em;
      color: var(--dim); margin-bottom: 10px;
    }
    .trips-placeholder {
      color: var(--dim); font-size: 13px; font-style: italic;
      padding: 10px 0;
    }
    .trips-loading { color: var(--muted); font-size: 13px; padding: 10px 0; }
    .mini-table { width: 100%; border-collapse: collapse; }
    .mini-table th {
      font-size: 11px; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.05em; color: var(--dim);
      padding: 6px 10px; text-align: left;
      border-bottom: 1px solid var(--border);
    }
    .mini-table td {
      padding: 8px 10px; font-size: 12px;
      border-bottom: 1px solid rgba(148,163,184,0.06);
    }
    .mini-table tbody tr:last-child td { border-bottom: none; }
    .score-bar-wrap { display: flex; align-items: center; gap: 8px; }
    .score-bar { height: 5px; border-radius: 3px; background: rgba(148,163,184,0.15); width: 80px; overflow: hidden; }
    .score-bar-fill { height: 100%; border-radius: 3px; }
    .score-low { background: #22c55e; }
    .score-med { background: #f59e0b; }
    .score-high { background: #ef4444; }

    /* ── Edit Modal ── */
    .modal-overlay {
      display: none;
      position: fixed; inset: 0; z-index: 100;
      background: rgba(0,0,0,0.65);
      backdrop-filter: blur(4px);
      align-items: center; justify-content: center; padding: 24px;
    }
    .modal-overlay.open { display: flex; }
    .modal {
      background: var(--surface);
      border: 1px solid rgba(148,163,184,0.14);
      border-radius: 14px;
      width: 100%; max-width: 480px;
      box-shadow: 0 24px 48px rgba(0,0,0,0.6);
      animation: slideUp 0.18s ease;
    }
    @keyframes slideUp { from { transform: translateY(12px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
    .modal-header {
      padding: 20px 24px 0;
      display: flex; align-items: center; justify-content: space-between;
    }
    .modal-title { font-size: 16px; font-weight: 800; color: #f8fafc; }
    .modal-close {
      background: none; border: none; cursor: pointer;
      color: var(--dim); font-size: 20px; line-height: 1; padding: 2px;
    }
    .modal-close:hover { color: var(--text); }
    .modal-body { padding: 20px 24px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .modal-body .field-full { grid-column: 1 / -1; }
    .modal-field label {
      display: block; font-size: 11px; font-weight: 700;
      text-transform: uppercase; letter-spacing: 0.06em;
      color: var(--dim); margin-bottom: 6px;
    }
    .modal-field input {
      width: 100%;
      background: rgba(15,23,42,0.8);
      border: 1px solid rgba(148,163,184,0.15);
      border-radius: 8px; padding: 9px 12px;
      color: var(--text); font-size: 13px; outline: none;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .modal-field input:focus {
      border-color: rgba(8,145,178,0.55);
      box-shadow: 0 0 0 3px rgba(8,145,178,0.1);
    }
    .modal-footer {
      padding: 0 24px 20px;
      display: flex; gap: 10px; justify-content: flex-end;
    }
    .btn-secondary {
      font-size: 13px; font-weight: 700;
      background: rgba(148,163,184,0.08); color: var(--muted);
      border: 1px solid var(--border); border-radius: 8px;
      padding: 9px 18px; cursor: pointer;
    }
    .btn-primary {
      font-size: 13px; font-weight: 700;
      background: var(--accent); color: #fff;
      border: none; border-radius: 8px; padding: 9px 20px; cursor: pointer;
      transition: background 0.15s;
    }
    .btn-primary:hover { background: var(--accent-h); }

    /* ── Empty state ── */
    .empty-state {
      text-align: center; padding: 52px 24px; color: var(--dim);
    }
    .empty-state-icon { font-size: 40px; margin-bottom: 14px; }
    .empty-state p { font-size: 14px; }

    /* ── Responsive ── */
    @media (max-width: 768px) {
      .stats-row { grid-template-columns: repeat(2, 1fr); }
      .topbar { padding: 0 16px; }
      .main { padding: 18px 16px 48px; }
      .stat-pill { display: none; }
      table { font-size: 12px; }
      .expand-content { padding-left: 16px; }
    }
    @media (max-width: 520px) {
      .stats-row { grid-template-columns: 1fr 1fr; }
      .modal-body { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>

<!-- ── Topbar ── -->
<header class="topbar">
  <div class="topbar-left">
    <div class="brand-icon">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#67e8f9" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
      </svg>
    </div>
    <span class="brand-name">SafeDrive</span>
    <span class="brand-badge">Admin</span>
  </div>
  <div class="topbar-right">
    <span class="stat-pill">Users <span>{{ stats.total_users }}</span></span>
    <span class="stat-pill">Trips <span>{{ stats.total_trips }}</span></span>
    <a class="btn-logout" href="/api/admin/logout">Sign out</a>
  </div>
</header>

<!-- ── Main ── -->
<main class="main">

  <!-- Stats row -->
  <div class="stats-row">
    <div class="stat-card stat-accent">
      <div class="stat-card-label">Total users</div>
      <div class="stat-card-value">{{ stats.total_users }}</div>
      <div class="stat-card-sub">registered accounts</div>
    </div>
    <div class="stat-card">
      <div class="stat-card-label">Total trips</div>
      <div class="stat-card-value">{{ stats.total_trips }}</div>
      <div class="stat-card-sub">synced from devices</div>
    </div>
    <div class="stat-card stat-warn">
      <div class="stat-card-label">Total alerts</div>
      <div class="stat-card-value">{{ stats.total_alerts }}</div>
      <div class="stat-card-sub">drowsiness events</div>
    </div>
    <div class="stat-card">
      <div class="stat-card-label">New this month</div>
      <div class="stat-card-value">{{ stats.new_this_month }}</div>
      <div class="stat-card-sub">registrations</div>
    </div>
  </div>

  <!-- Users section -->
  <div class="section-head">
    <div>
      <span class="section-title">Registered Users</span>
      <span class="section-count">{{ users | length }}</span>
    </div>
    <div class="search-wrap">
      <svg class="search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
      <input type="text" id="search-input" placeholder="Search users…" oninput="filterUsers(this.value)">
    </div>
  </div>

  {% if users %}
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th></th>
          <th>Name</th>
          <th>Email</th>
          <th>Phone</th>
          <th>Joined</th>
          <th>Trips</th>
          <th>Peak risk</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody id="users-tbody">
        {% for u in users %}
        <tr class="user-row" data-user-id="{{ u.id }}"
            data-name="{{ u.name }}"
            data-email="{{ u.email }}"
            data-phone="{{ u.phone or '' }}"
            data-dob="{{ u.dob or '' }}"
            data-emergency="{{ u.emergency_contact or '' }}">
          <td>
            <button class="expand-btn" id="exp-btn-{{ u.id }}"
                    onclick="toggleExpand({{ u.id }})" title="Show details">
              ▸
            </button>
          </td>
          <td>
            <div class="user-name">{{ u.name }}</div>
            <div class="user-email">{{ u.email }}</div>
          </td>
          <td>{{ u.email }}</td>
          <td>{{ u.phone or '—' }}</td>
          <td>{{ u.joined }}</td>
          <td>{{ u.trip_count }}</td>
          <td>
            {% if u.peak_risk == 'High' %}
            <span class="badge badge-high">High</span>
            {% elif u.peak_risk == 'Medium' %}
            <span class="badge badge-medium">Medium</span>
            {% elif u.peak_risk == 'Low' %}
            <span class="badge badge-low">Low</span>
            {% else %}
            <span class="badge badge-none">—</span>
            {% endif %}
          </td>
          <td>
            <div class="action-group" id="actions-{{ u.id }}">
              <button class="btn-edit"
                      onclick="openEdit({{ u.id }}, {{ u.name|tojson }}, {{ u.email|tojson }}, {{ (u.phone or '')|tojson }}, {{ (u.dob or '')|tojson }}, {{ (u.emergency_contact or '')|tojson }})">
                Edit
              </button>
              <button class="btn-del" onclick="askDelete({{ u.id }})">Delete</button>
            </div>
          </td>
        </tr>
        <!-- Expanded detail row -->
        <tr class="expand-row" id="expand-{{ u.id }}">
          <td colspan="8">
            <div class="expand-content">
              <div class="expand-meta">
                <div class="meta-item">
                  <div class="meta-label">Date of birth</div>
                  <div class="meta-value">{{ u.dob or '—' }}</div>
                </div>
                <div class="meta-item">
                  <div class="meta-label">Emergency contact</div>
                  <div class="meta-value">{{ u.emergency_contact or '—' }}</div>
                </div>
                <div class="meta-item">
                  <div class="meta-label">Account created</div>
                  <div class="meta-value">{{ u.created_at }}</div>
                </div>
                <div class="meta-item">
                  <div class="meta-label">Last updated</div>
                  <div class="meta-value">{{ u.updated_at }}</div>
                </div>
              </div>
              <div class="trips-section">
                <div class="trips-title">Trip history</div>
                <div id="trips-{{ u.id }}" class="trips-loading">Loading…</div>
              </div>
            </div>
          </td>
        </tr>
        {% endfor %}
      </tbody>
    </table>
  </div>
  {% else %}
  <div class="table-wrap">
    <div class="empty-state">
      <div class="empty-state-icon">👥</div>
      <p>No users registered yet.</p>
    </div>
  </div>
  {% endif %}
</main>

<!-- ── Edit modal ── -->
<div class="modal-overlay" id="modal-overlay" onclick="handleOverlayClick(event)">
  <div class="modal" id="modal-box">
    <div class="modal-header">
      <span class="modal-title">Edit User</span>
      <button class="modal-close" onclick="closeEdit()" title="Close">&times;</button>
    </div>
    <form id="edit-form" method="POST">
      <input type="hidden" name="csrf_token" value="{{ csrf_token }}">
      <div class="modal-body">
        <div class="modal-field field-full">
          <label>Full name</label>
          <input type="text" name="name" id="edit-name" required>
        </div>
        <div class="modal-field field-full">
          <label>Email address</label>
          <input type="email" name="email" id="edit-email" required>
        </div>
        <div class="modal-field">
          <label>Phone</label>
          <input type="text" name="phone" id="edit-phone">
        </div>
        <div class="modal-field">
          <label>Date of birth</label>
          <input type="text" name="dob" id="edit-dob" placeholder="YYYY-MM-DD">
        </div>
        <div class="modal-field field-full">
          <label>Emergency contact</label>
          <input type="text" name="emergency_contact" id="edit-emergency">
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn-secondary" onclick="closeEdit()">Cancel</button>
        <button type="submit" class="btn-primary">Save changes</button>
      </div>
    </form>
  </div>
</div>

<!-- Hidden delete forms (one per user) -->
{% for u in users %}
<form id="del-form-{{ u.id }}" method="POST"
      action="/api/admin/users/{{ u.id }}/delete" style="display:none;">
  <input type="hidden" name="csrf_token" value="{{ csrf_token }}">
</form>
{% endfor %}

<script>
// ── Expand rows ──────────────────────────────────────────────────────────
function toggleExpand(uid) {
  var row = document.getElementById('expand-' + uid);
  var btn = document.getElementById('exp-btn-' + uid);
  var open = row.style.display === 'table-row';
  row.style.display = open ? 'none' : 'table-row';
  btn.textContent = open ? '▸' : '▾';
  if (!open) loadTrips(uid);
}

async function loadTrips(uid) {
  var container = document.getElementById('trips-' + uid);
  container.innerHTML = '<span class="trips-loading">Loading trip history…</span>';
  try {
    var resp = await fetch('/api/admin/users/' + uid + '/trips');
    if (!resp.ok) throw new Error('Network error');
    var data = await resp.json();
    renderTrips(container, data.trips);
  } catch(e) {
    container.innerHTML = '<span class="trips-placeholder">Failed to load trip data.</span>';
  }
}

function renderTrips(container, trips) {
  if (!trips || !trips.length) {
    container.innerHTML = '<p class="trips-placeholder">No trips synced yet — trip data is stored locally on the driver\'s device until it is uploaded.</p>';
    return;
  }
  var html = '<table class="mini-table"><thead><tr>'
    + '<th>Date</th><th>Duration</th><th>Avg score</th>'
    + '<th>Alerts</th><th>Risk</th></tr></thead><tbody>';
  trips.forEach(function(t) {
    var pct = Math.round(t.avg_score || 0);
    var scoreClass = pct >= 60 ? 'score-high' : pct >= 30 ? 'score-med' : 'score-low';
    var riskClass = t.risk_level === 'High' ? 'badge-high' : t.risk_level === 'Medium' ? 'badge-medium' : 'badge-low';
    html += '<tr>'
      + '<td>' + (t.date || '—') + '</td>'
      + '<td>' + fmtDuration(t.duration_seconds) + '</td>'
      + '<td><div class="score-bar-wrap">'
        + '<div class="score-bar"><div class="score-bar-fill ' + scoreClass + '" style="width:' + pct + '%"></div></div>'
        + '<span>' + pct + '%</span></div></td>'
      + '<td>' + (t.alerts || 0) + '</td>'
      + '<td><span class="badge ' + riskClass + '">' + (t.risk_level || 'Low') + '</span></td>'
      + '</tr>';
  });
  html += '</tbody></table>';
  container.innerHTML = html;
}

function fmtDuration(secs) {
  if (!secs) return '—';
  var m = Math.floor(secs / 60), s = secs % 60;
  return (m > 0 ? m + 'm ' : '') + s + 's';
}

// ── Edit modal ────────────────────────────────────────────────────────────
function openEdit(id, name, email, phone, dob, emergency) {
  document.getElementById('edit-form').action = '/api/admin/users/' + id + '/edit';
  document.getElementById('edit-name').value = name;
  document.getElementById('edit-email').value = email;
  document.getElementById('edit-phone').value = phone;
  document.getElementById('edit-dob').value = dob;
  document.getElementById('edit-emergency').value = emergency;
  document.getElementById('modal-overlay').classList.add('open');
  document.getElementById('edit-name').focus();
}

function closeEdit() {
  document.getElementById('modal-overlay').classList.remove('open');
}

function handleOverlayClick(e) {
  if (e.target === document.getElementById('modal-overlay')) closeEdit();
}

document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') closeEdit();
});

// ── Delete confirmation ───────────────────────────────────────────────────
function askDelete(uid) {
  var actions = document.getElementById('actions-' + uid);
  actions.innerHTML =
    '<span style="font-size:12px;color:#94a3b8;margin-right:6px;">Delete this user?</span>'
    + '<button class="btn-confirm-del" onclick="confirmDelete(' + uid + ')">Yes, delete</button>'
    + '<button class="btn-cancel-del" onclick="cancelDelete(' + uid + ')">Cancel</button>';
}

function confirmDelete(uid) {
  document.getElementById('del-form-' + uid).submit();
}

function cancelDelete(uid) {
  var row = document.querySelector('[data-user-id="' + uid + '"]');
  var name  = row.dataset.name;
  var email = row.dataset.email;
  var phone = row.dataset.phone;
  var dob   = row.dataset.dob;
  var emerg = row.dataset.emergency;
  document.getElementById('actions-' + uid).innerHTML =
    '<button class="btn-edit" onclick="openEdit(' + uid + ',' + JSON.stringify(name) + ',' + JSON.stringify(email) + ',' + JSON.stringify(phone) + ',' + JSON.stringify(dob) + ',' + JSON.stringify(emerg) + ')">Edit</button>'
    + '<button class="btn-del" onclick="askDelete(' + uid + ')">Delete</button>';
}

// ── Search / filter ────────────────────────────────────────────────────────
function filterUsers(q) {
  var val = q.toLowerCase();
  document.querySelectorAll('#users-tbody .user-row').forEach(function(row) {
    var uid = row.dataset.userId;
    var match = row.textContent.toLowerCase().includes(val);
    row.style.display = match ? '' : 'none';
    var exp = document.getElementById('expand-' + uid);
    if (exp) { exp.style.display = 'none'; document.getElementById('exp-btn-' + uid).textContent = '▸'; }
  });
}
</script>
</body>
</html>"""
