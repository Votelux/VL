require("dotenv").config();

const express = require("express");
const session = require("express-session");
const path = require("path");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "votelux_db",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: "utf8mb4"
});

const contestants = [
  ["CT-001", "Liya Bekele", "Creative Leadership", "LB"],
  ["CT-002", "Dawit Tadesse", "Community Impact", "DT"],
  ["CT-003", "Hana Alemu", "Academic Excellence", "HA"],
  ["CT-004", "Nahom Girma", "Innovation", "NG"],
  ["CT-005", "Selamawit Kebede", "Team Spirit", "SK"],
  ["CT-006", "Yonatan Haile", "Public Speaking", "YH"],
  ["CT-007", "Mekdes Tesfaye", "Arts & Culture", "MT"],
  ["CT-008", "Abel Worku", "Environmental Action", "AW"],
  ["CT-009", "Blue Nile Innovations", "Technology & Innovation", "BN"],
  ["CT-010", "Addis Creative Hub", "Arts & Creative Enterprise", "AC"],
  ["CT-011", "Ethio Green Solutions", "Environmental Responsibility", "EG"],
  ["CT-012", "Habesha Community Network", "Community Development", "HC"]
];

// Presentation-only starting totals; these are not database vote records.
const sampleVoteTotals = {
  "CT-001": 3180, "CT-002": 3162, "CT-003": 3147, "CT-004": 1840,
  "CT-005": 1495, "CT-006": 1120, "CT-007": 865, "CT-008": 640,
  "CT-009": 420, "CT-010": 275, "CT-011": 160, "CT-012": 85
};

app.use(express.json({ limit: "10kb" }));
app.use(session({
  name: "votelux.sid",
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 4 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));
app.use("/voting", express.static(path.join(__dirname, "voting")));

function requireLogin(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ message: "Please log in first." });
  next();
}

app.post("/api/login", async (req, res) => {
  try {
    const identifier = String(req.body.identifier || "").trim();
    const password = String(req.body.password || "");
    if (!identifier || !password) {
      return res.status(400).json({ message: "Enter a VOTELUX demo username and password." });
    }
    if (identifier.length > 150 || password.length > 72) {
      return res.status(400).json({ message: "Username or password is too long." });
    }

    // First sign-in creates a VOTELUX-only demo account automatically.
    // Returning users must provide the same password. Only a bcrypt hash is stored.
    const [rows] = await pool.execute(
      "SELECT id, username, password FROM demo_users WHERE username = ? LIMIT 1",
      [identifier]
    );

    let user;
    if (rows.length) {
      const valid = password === rows[0].password;
      if (!valid) {
        return res.status(401).json({ message: "That VOTELUX username already exists. Check its demo password." });
      }
      user = rows[0];
    } else {
      const [created] = await pool.execute(
        "INSERT INTO demo_users (username, email, password) VALUES (?, NULL, ?)",
        [identifier, password]
      );
      user = { id: created.insertId, username: identifier };
    }

    req.session.userId = user.id;
    req.session.username = user.username;
    return res.json({ message: "VOTELUX demo sign-in successful.", redirect: "/voting/" });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "This username was just created in another session. Please try signing in again." });
    }
    console.error("Login error:", error);
    return res.status(500).json({ message: "Could not sign in. Check the server terminal and MySQL connection." });
  }
});

app.get("/api/me", requireLogin, (req, res) => res.json({ username: req.session.username }));
app.post("/api/logout", requireLogin, (req, res) => {
  req.session.destroy(() => res.json({ message: "Logged out.", redirect: "/" }));
});

app.get("/api/contestants", requireLogin, async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.name, c.category, c.initials, COUNT(v.id) AS actual_votes
      FROM contestants c LEFT JOIN votes v ON v.contestant_id = c.id
      GROUP BY c.id, c.name, c.category, c.initials ORDER BY c.id
    `);
    const [myVotes] = await pool.execute("SELECT contestant_id FROM votes WHERE user_id = ? LIMIT 1", [req.session.userId]);
    const data = rows.map(row => ({
      ...row,
      votes: Number(sampleVoteTotals[row.id] || 0) + Number(row.actual_votes || 0)
    }));
    res.json({ contestants: data, myVote: myVotes.length ? myVotes[0].contestant_id : null });
  } catch (error) {
    console.error("Contestant query error:", error);
    res.status(500).json({ message: "Could not load contestants." });
  }
});

app.post("/api/vote", requireLogin, async (req, res) => {
  try {
    const contestantId = String(req.body.contestantId || "");
    const [candidate] = await pool.execute("SELECT id FROM contestants WHERE id = ?", [contestantId]);
    if (!candidate.length) return res.status(400).json({ message: "Please choose a valid contestant." });
    const [prior] = await pool.execute("SELECT id FROM votes WHERE user_id = ?", [req.session.userId]);
    if (prior.length) return res.status(409).json({ message: "You have already voted. Each VOTELUX account can vote once." });
    const [countRows] = await pool.execute("SELECT COUNT(*) AS total FROM votes WHERE contestant_id = ?", [contestantId]);
    const currentActual = Number(countRows[0].total || 0);
    if (Number(sampleVoteTotals[contestantId] || 0) + currentActual >= 3499) {
      return res.status(409).json({ message: "This contestant has reached the 3,499 vote display limit." });
    }
    await pool.execute("INSERT INTO votes (user_id, contestant_id) VALUES (?, ?)", [req.session.userId, contestantId]);
    res.status(201).json({ message: "Your vote has been recorded. Thank you for participating!" });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ message: "This VOTELUX account has already voted." });
    console.error("Vote error:", error);
    res.status(500).json({ message: "Could not record vote." });
  }
});

app.get("/api/results", requireLogin, async (_req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.name, COUNT(v.id) AS actual_votes
      FROM contestants c LEFT JOIN votes v ON v.contestant_id = c.id
      GROUP BY c.id, c.name
    `);
    const results = rows.map(row => ({
      id: row.id, name: row.name,
      votes: Number(sampleVoteTotals[row.id] || 0) + Number(row.actual_votes || 0)
    })).sort((a, b) => b.votes - a.votes || a.id.localeCompare(b.id));
    const total = results.reduce((sum, item) => sum + item.votes, 0);
    res.json({ results, total });
  } catch (error) {
    console.error("Results query error:", error);
    res.status(500).json({ message: "Could not load results." });
  }
});

app.get("/api/status", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "MySQL connected", emailNotificationsConfigured: Boolean(process.env.NOTIFY_EMAIL && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) });
  } catch (error) {
    res.status(503).json({ status: "error", database: "MySQL disconnected", message: error.message });
  }
});

async function initializeDatabase() {
  await pool.query(`CREATE TABLE IF NOT EXISTS demo_users (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(150) NOT NULL UNIQUE,
    email VARCHAR(150) NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  // Keep databases created by earlier VOTELUX ZIP versions compatible with login-only accounts.
  await pool.query("ALTER TABLE demo_users MODIFY username VARCHAR(150) NOT NULL");
  await pool.query("ALTER TABLE demo_users MODIFY email VARCHAR(150) NULL");
  await pool.query(`CREATE TABLE IF NOT EXISTS contestants (
    id VARCHAR(10) NOT NULL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    category VARCHAR(150) NOT NULL,
    initials VARCHAR(5) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await pool.query(`CREATE TABLE IF NOT EXISTS votes (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL UNIQUE,
    contestant_id VARCHAR(10) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_votes_user FOREIGN KEY (user_id) REFERENCES demo_users(id) ON DELETE CASCADE,
    CONSTRAINT fk_votes_contestant FOREIGN KEY (contestant_id) REFERENCES contestants(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  for (const c of contestants) {
    await pool.execute(
      `INSERT INTO contestants (id, name, category, initials) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), category=VALUES(category), initials=VALUES(initials)`, c
    );
  }
}

async function start() {
  await initializeDatabase();
  app.listen(PORT, () => {
    console.log(`VOTELUX running at http://localhost:${PORT}`);
    console.log(`MySQL database ready: ${process.env.DB_NAME || "votelux_db"}`);
    console.log(`Voting page: http://localhost:${PORT}/voting/`);
  });
}

start().catch(error => {
  console.error("Could not start VOTELUX. Check that XAMPP MySQL is running and .env is correct.", error.message);
  process.exit(1);
});
