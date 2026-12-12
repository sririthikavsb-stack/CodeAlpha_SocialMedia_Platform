const express = require("express");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const path = require("path");

const {
    initializeDatabase,
    getDatabase,
    saveDatabase
} = require("./src/database");

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
    secret: process.env.SESSION_SECRET || "social-media-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax"
    }
}));

app.use(express.static(path.join(__dirname, "public")));

function getUser(req) {
    if (!req.session.userId) return null;

    const db = getDatabase();
    const result = db.exec(
        "SELECT id, username, email, bio FROM users WHERE id = ?",
        [req.session.userId]
    );

    if (!result.length || !result[0].values.length) return null;

    const [id, username, email, bio] = result[0].values[0];

    return { id, username, email, bio };
}

function requireLogin(req, res, next) {
    if (!getUser(req)) {
        return res.status(401).json({ error: "Please login first" });
    }

    next();
}

function query(sql, params = []) {
    const db = getDatabase();
    const result = db.exec(sql, params);

    if (!result.length) return [];

    return result[0].values.map(row => {
        const obj = {};
        result[0].columns.forEach((column, index) => {
            obj[column] = row[index];
        });
        return obj;
    });
}

// Register
app.post("/api/register", async (req, res) => {
    try {
        const { username, email, password } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({
                error: "All fields are required"
            });
        }

        if (username.trim().length < 3 || password.length < 6) {
            return res.status(400).json({
                error: "Username must have 3 characters and password 6 characters"
            });
        }

        const db = getDatabase();
        const existing = query(
            "SELECT id FROM users WHERE username = ? OR email = ?",
            [username.trim(), email.trim().toLowerCase()]
        );

        if (existing.length) {
            return res.status(409).json({
                error: "Username or email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        db.run(
            "INSERT INTO users (username, email, password) VALUES (?, ?, ?)",
            [username.trim(), email.trim().toLowerCase(), hashedPassword]
        );

        saveDatabase();

        res.status(201).json({
            message: "Registration successful"
        });
    } catch (error) {
        res.status(500).json({ error: "Registration failed" });
    }
});

// Login
app.post("/api/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        const users = query(
            "SELECT * FROM users WHERE email = ?",
            [(email || "").trim().toLowerCase()]
        );

        if (!users.length) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        const valid = await bcrypt.compare(password || "", users[0].password);

        if (!valid) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        req.session.userId = users[0].id;

        res.json({
            message: "Login successful",
            user: getUser(req)
        });
    } catch (error) {
        res.status(500).json({ error: "Login failed" });
    }
});

// Current user
app.get("/api/me", requireLogin, (req, res) => {
    res.json({ user: getUser(req) });
});

// Logout
app.post("/api/logout", requireLogin, (req, res) => {
    req.session.destroy(() => {
        res.json({ message: "Logged out successfully" });
    });
});

// Update profile
app.put("/api/profile", requireLogin, (req, res) => {
    const { username, bio } = req.body;
    const db = getDatabase();

    if (!username || username.trim().length < 3) {
        return res.status(400).json({ error: "Enter a valid username" });
    }

    try {
        db.run(
            "UPDATE users SET username = ?, bio = ? WHERE id = ?",
            [username.trim(), (bio || "").trim(), req.session.userId]
        );

        saveDatabase();

        res.json({ message: "Profile updated", user: getUser(req) });
    } catch (error) {
        res.status(409).json({ error: "Username may already be taken" });
    }
});

// Create post
app.post("/api/posts", requireLogin, (req, res) => {
    const { content } = req.body;

    if (!content || !content.trim()) {
        return res.status(400).json({ error: "Post cannot be empty" });
    }

    const db = getDatabase();

    db.run(
        "INSERT INTO posts (user_id, content) VALUES (?, ?)",
        [req.session.userId, content.trim()]
    );

    saveDatabase();

    res.status(201).json({ message: "Post created successfully" });
});

// Get all posts
app.get("/api/posts", (req, res) => {
    const currentUser = getUser(req);
    const userId = currentUser ? currentUser.id : 0;

    const posts = query(`
        SELECT
            posts.id,
            posts.user_id,
            posts.content,
            posts.created_at,
            users.username,
            (SELECT COUNT(*) FROM likes WHERE likes.post_id = posts.id) AS like_count,
            (SELECT COUNT(*) FROM comments WHERE comments.post_id = posts.id) AS comment_count,
            (SELECT COUNT(*) FROM likes WHERE likes.post_id = posts.id AND likes.user_id = ?) AS liked
        FROM posts
        JOIN users ON users.id = posts.user_id
        ORDER BY posts.id DESC
    `, [userId]);

    res.json({ posts });
});

// Edit post
app.put("/api/posts/:id", requireLogin, (req, res) => {
    const { content } = req.body;
    const db = getDatabase();

    if (!content || !content.trim()) {
        return res.status(400).json({ error: "Post cannot be empty" });
    }

    const post = query(
        "SELECT id FROM posts WHERE id = ? AND user_id = ?",
        [req.params.id, req.session.userId]
    );

    if (!post.length) {
        return res.status(404).json({ error: "Post not found or not yours" });
    }

    db.run(
        "UPDATE posts SET content = ? WHERE id = ?",
        [content.trim(), req.params.id]
    );

    saveDatabase();

    res.json({ message: "Post updated successfully" });
});

// Delete post
app.delete("/api/posts/:id", requireLogin, (req, res) => {
    const db = getDatabase();

    const post = query(
        "SELECT id FROM posts WHERE id = ? AND user_id = ?",
        [req.params.id, req.session.userId]
    );

    if (!post.length) {
        return res.status(404).json({ error: "Post not found or not yours" });
    }

    db.run("DELETE FROM comments WHERE post_id = ?", [req.params.id]);
    db.run("DELETE FROM likes WHERE post_id = ?", [req.params.id]);
    db.run("DELETE FROM posts WHERE id = ?", [req.params.id]);

    saveDatabase();

    res.json({ message: "Post deleted successfully" });
});

// Like / Unlike
app.post("/api/posts/:id/like", requireLogin, (req, res) => {
    const db = getDatabase();

    const post = query(
        "SELECT id FROM posts WHERE id = ?",
        [req.params.id]
    );

    if (!post.length) {
        return res.status(404).json({ error: "Post not found" });
    }

    const existing = query(
        "SELECT id FROM likes WHERE post_id = ? AND user_id = ?",
        [req.params.id, req.session.userId]
    );

    if (existing.length) {
        db.run(
            "DELETE FROM likes WHERE post_id = ? AND user_id = ?",
            [req.params.id, req.session.userId]
        );
    } else {
        db.run(
            "INSERT INTO likes (post_id, user_id) VALUES (?, ?)",
            [req.params.id, req.session.userId]
        );
    }

    saveDatabase();

    res.json({ liked: !existing.length });
});

// Add comment
app.post("/api/posts/:id/comments", requireLogin, (req, res) => {
    const { content } = req.body;
    const db = getDatabase();

    if (!content || !content.trim()) {
        return res.status(400).json({ error: "Comment cannot be empty" });
    }

    const post = query(
        "SELECT id FROM posts WHERE id = ?",
        [req.params.id]
    );

    if (!post.length) {
        return res.status(404).json({ error: "Post not found" });
    }

    db.run(
        "INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)",
        [req.params.id, req.session.userId, content.trim()]
    );

    saveDatabase();

    res.status(201).json({ message: "Comment added" });
});

// Get comments
app.get("/api/posts/:id/comments", (req, res) => {
    const comments = query(`
        SELECT comments.id, comments.content, comments.created_at, users.username
        FROM comments
        JOIN users ON users.id = comments.user_id
        WHERE comments.post_id = ?
        ORDER BY comments.id ASC
    `, [req.params.id]);

    res.json({ comments });
});

// Follow / Unfollow
app.post("/api/users/:id/follow", requireLogin, (req, res) => {
    const db = getDatabase();
    const targetId = Number(req.params.id);
    const currentId = req.session.userId;

    if (!Number.isInteger(targetId) || targetId <= 0 || targetId === currentId) {
        return res.status(400).json({ error: "Invalid user" });
    }

    const target = query("SELECT id FROM users WHERE id = ?", [targetId]);

    if (!target.length) {
        return res.status(404).json({ error: "User not found" });
    }

    const existing = query(
        "SELECT id FROM follows WHERE follower_id = ? AND following_id = ?",
        [currentId, targetId]
    );

    if (existing.length) {
        db.run(
            "DELETE FROM follows WHERE follower_id = ? AND following_id = ?",
            [currentId, targetId]
        );
    } else {
        db.run(
            "INSERT INTO follows (follower_id, following_id) VALUES (?, ?)",
            [currentId, targetId]
        );
    }

    saveDatabase();

    res.json({ following: !existing.length });
});

// List users
app.get("/api/users", requireLogin, (req, res) => {
    const users = query(`
        SELECT
            users.id,
            users.username,
            users.bio,
            (SELECT COUNT(*) FROM follows WHERE following_id = users.id) AS followers,
            (SELECT COUNT(*) FROM follows WHERE follower_id = users.id) AS following,
            (SELECT COUNT(*) FROM follows WHERE follower_id = ? AND following_id = users.id) AS is_following
        FROM users
        WHERE users.id != ?
        ORDER BY users.username
    `, [req.session.userId, req.session.userId]);

    res.json({ users });
});

// Start server
async function startServer() {
    await initializeDatabase();

    app.listen(PORT, () => {
        console.log(`Social Media Platform running at http://localhost:${PORT}`);
    });
}

startServer().catch(error => {
    console.error("Server startup failed:", error);
});