const authPage = document.getElementById("authPage");
const mainApp = document.getElementById("mainApp");
const authForm = document.getElementById("authForm");
const loginTab = document.getElementById("loginTab");
const registerTab = document.getElementById("registerTab");
const usernameGroup = document.getElementById("usernameGroup");
const authSubmit = document.getElementById("authSubmit");
const authMessage = document.getElementById("authMessage");

let isRegister = false;
let currentUser = null;

async function api(url, options = {}) {
    const response = await fetch(url, {
        credentials: "same-origin",
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Something went wrong");
    }

    return data;
}

function showMessage(element, message, success = false) {
    element.textContent = message;
    element.style.color = success ? "#16834a" : "#e04462";
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

// Switch between login and register
loginTab.addEventListener("click", () => {
    isRegister = false;
    updateAuthMode();
});

registerTab.addEventListener("click", () => {
    isRegister = true;
    updateAuthMode();
});

function updateAuthMode() {
    loginTab.classList.toggle("active", !isRegister);
    registerTab.classList.toggle("active", isRegister);

    usernameGroup.classList.toggle("hidden", !isRegister);
    document.getElementById("username").required = isRegister;

    authSubmit.textContent = isRegister ? "Create Account" : "Login";
    authMessage.textContent = "";
}

// Register and login
authForm.addEventListener("submit", async event => {
    event.preventDefault();

    const email = document.getElementById("email").value;
    const password = document.getElementById("password").value;
    const username = document.getElementById("username").value;

    const endpoint = isRegister ? "/api/register" : "/api/login";

    const body = isRegister
        ? { username, email, password }
        : { email, password };

    authSubmit.disabled = true;

    try {
        const result = await api(endpoint, {
            method: "POST",
            body: JSON.stringify(body)
        });

        if (isRegister) {
            showMessage(authMessage, "Account created! Please login.", true);
            authForm.reset();
            isRegister = false;
            updateAuthMode();
        } else {
            currentUser = result.user;
            authForm.reset();
            showMainApp();
        }
    } catch (error) {
        showMessage(authMessage, error.message);
    } finally {
        authSubmit.disabled = false;
    }
});

// Show main application
function showMainApp() {
    authPage.classList.add("hidden");
    mainApp.classList.remove("hidden");

    document.getElementById("welcomeUser").textContent =
        "Hi, " + currentUser.username;

    loadPosts();
    loadProfile();
    showSection("feed");
}

// Check existing login session
async function checkLogin() {
    try {
        const result = await api("/api/me");
        currentUser = result.user;
        showMainApp();
    } catch (error) {
        authPage.classList.remove("hidden");
        mainApp.classList.add("hidden");
    }
}

// Logout
document.getElementById("logoutBtn").addEventListener("click", async () => {
    try {
        await api("/api/logout", { method: "POST" });
        currentUser = null;
        mainApp.classList.add("hidden");
        authPage.classList.remove("hidden");
        showMessage(authMessage, "Logged out successfully", true);
    } catch (error) {
        alert(error.message);
    }
});

// Navigation
document.querySelectorAll(".nav-btn").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.section);
    });
});

function showSection(section) {
    document.querySelectorAll(".section").forEach(item => {
        item.classList.add("hidden");
    });

    document.getElementById(section + "Section").classList.remove("hidden");

    document.querySelectorAll(".nav-btn").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.section === section
        );
    });

    if (section === "feed") loadPosts();
    if (section === "profile") loadProfile();
    if (section === "people") loadUsers();
}

// Create post
document.getElementById("postForm").addEventListener("submit", async event => {
    event.preventDefault();

    const input = document.getElementById("postContent");
    const content = input.value.trim();

    if (!content) return;

    try {
        await api("/api/posts", {
            method: "POST",
            body: JSON.stringify({ content })
        });

        input.value = "";
        loadPosts();
    } catch (error) {
        alert(error.message);
    }
});

// Load posts
async function loadPosts() {
    const container = document.getElementById("postsContainer");

    try {
        const result = await api("/api/posts");

        if (!result.posts.length) {
            container.innerHTML =
                '<div class="empty-message">No posts yet. Be the first to share!</div>';
            return;
        }

        container.innerHTML = result.posts.map(post => `
            <article class="post-card">
                <div class="post-header">
                    <div>
                        <div class="post-author">${escapeHTML(post.username)}</div>
                        <div class="post-date">${escapeHTML(post.created_at)}</div>
                    </div>
                    ${post.user_id === currentUser.id ? `
                        <button class="action-btn delete-post" data-id="${post.id}">
                            Delete
                        </button>
                    ` : ""}
                </div>

                <div class="post-content">${escapeHTML(post.content)}</div>

                <div class="post-actions">
                    <button class="action-btn like-btn ${post.liked ? "liked" : ""}"
                        data-id="${post.id}">
                        ${post.liked ? "❤️ Liked" : "♡ Like"} (${post.like_count})
                    </button>

                    <button class="action-btn comment-toggle" data-id="${post.id}">
                        💬 Comments (${post.comment_count})
                    </button>
                </div>

                <div class="comment-area hidden" id="comments-${post.id}">
                    <div class="comment-list" id="commentList-${post.id}"></div>

                    <form class="comment-form" data-id="${post.id}">
                        <input type="text" placeholder="Write a comment..." required>
                        <button type="submit" class="primary-btn">Send</button>
                    </form>
                </div>
            </article>
        `).join("");

    } catch (error) {
        container.innerHTML =
            '<div class="empty-message">Unable to load posts.</div>';
    }
}

// Post actions
document.getElementById("postsContainer").addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (!button) return;

    const postId = button.dataset.id;

    try {
        if (button.classList.contains("like-btn")) {
            await api(`/api/posts/${postId}/like`, { method: "POST" });
            loadPosts();
        }

        if (button.classList.contains("delete-post")) {
            if (confirm("Are you sure you want to delete this post?")) {
                await api(`/api/posts/${postId}`, { method: "DELETE" });
                loadPosts();
            }
        }

        if (button.classList.contains("comment-toggle")) {
            const area = document.getElementById(`comments-${postId}`);
            area.classList.toggle("hidden");

            if (!area.classList.contains("hidden")) {
                loadComments(postId);
            }
        }
    } catch (error) {
        alert(error.message);
    }
});

// Add comment
document.getElementById("postsContainer").addEventListener("submit", async event => {
    if (!event.target.classList.contains("comment-form")) return;

    event.preventDefault();

    const postId = event.target.dataset.id;
    const input = event.target.querySelector("input");
    const content = input.value.trim();

    if (!content) return;

    try {
        await api(`/api/posts/${postId}/comments`, {
            method: "POST",
            body: JSON.stringify({ content })
        });

        input.value = "";
        loadComments(postId);
        loadPosts();
    } catch (error) {
        alert(error.message);
    }
});

// Load comments
async function loadComments(postId) {
    const container = document.getElementById(`commentList-${postId}`);

    try {
        const result = await api(`/api/posts/${postId}/comments`);

        if (!result.comments.length) {
            container.innerHTML = "<p>No comments yet.</p>";
            return;
        }

        container.innerHTML = result.comments.map(comment => `
            <div class="comment-item">
                <strong>${escapeHTML(comment.username)}</strong>:
                ${escapeHTML(comment.content)}
            </div>
        `).join("");
    } catch (error) {
        container.textContent = "Unable to load comments.";
    }
}

// Load profile
async function loadProfile() {
    try {
        const result = await api("/api/me");
        currentUser = result.user;

        document.getElementById("profileName").textContent = currentUser.username;
        document.getElementById("profileEmail").textContent = currentUser.email;
        document.getElementById("profileAvatar").textContent =
            currentUser.username.charAt(0).toUpperCase();

        document.getElementById("editUsername").value = currentUser.username;
        document.getElementById("editBio").value = currentUser.bio || "";

        document.getElementById("welcomeUser").textContent =
            "Hi, " + currentUser.username;
    } catch (error) {
        alert(error.message);
    }
}

// Update profile
document.getElementById("profileForm").addEventListener("submit", async event => {
    event.preventDefault();

    const username = document.getElementById("editUsername").value.trim();
    const bio = document.getElementById("editBio").value.trim();

    try {
        const result = await api("/api/profile", {
            method: "PUT",
            body: JSON.stringify({ username, bio })
        });

        currentUser = result.user;

        showMessage(
            document.getElementById("profileMessage"),
            "Profile updated successfully!",
            true
        );

        loadProfile();
    } catch (error) {
        showMessage(document.getElementById("profileMessage"), error.message);
    }
});

// Discover users
async function loadUsers() {
    const container = document.getElementById("usersContainer");

    try {
        const result = await api("/api/users");

        if (!result.users.length) {
            container.innerHTML =
                '<div class="empty-message">No other users yet. Invite a friend!</div>';
            return;
        }

        container.innerHTML = result.users.map(user => `
            <div class="user-card">
                <div class="avatar">${escapeHTML(user.username.charAt(0).toUpperCase())}</div>
                <h3>${escapeHTML(user.username)}</h3>
                <p>${escapeHTML(user.bio || "No bio available")}</p>

                <div class="user-stats">
                    ${user.followers} Followers · ${user.following} Following
                </div>

                <button class="follow-btn ${user.is_following ? "following" : ""}"
                    data-id="${user.id}">
                    ${user.is_following ? "Following" : "Follow"}
                </button>
            </div>
        `).join("");

    } catch (error) {
        container.innerHTML =
            '<div class="empty-message">Unable to load users.</div>';
    }
}

// Follow and unfollow
document.getElementById("usersContainer").addEventListener("click", async event => {
    const button = event.target.closest(".follow-btn");
    if (!button) return;

    try {
        await api(`/api/users/${button.dataset.id}/follow`, {
            method: "POST"
        });

        loadUsers();
    } catch (error) {
        alert(error.message);
    }
});

// Start application
checkLogin();
