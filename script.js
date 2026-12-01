"use strict";

/* EARNHUB — corrected interactive version */

const SUPABASE_URL = "https://nlkmmfmkysfwkcnaixgm.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_a04LsQgvcEM8VRYs2A4kmg_1R9Krmxd";

const $ = (id) => document.getElementById(id);

let supabaseClient = null;
let currentUser = null;
let authMode = "login";
let allTasks = [];
let activeTask = null;
let submittingQuiz = false;
let currentSubmissions = [];
let dashboardLoading = false;

function message(id, text, type = "") {
  const el = $(id);
  if (!el) return;

  el.textContent = text || "";
  el.className = "message" + (type ? " " + type + "-text" : "");
}

function showScreen(name) {
  $("authSection")?.classList.toggle("hidden", name !== "auth");
  $("dashboardSection")?.classList.toggle("hidden", name !== "dashboard");
}

function showView(id) {
  [
    "dashboardView",
    "tasksView",
    "submissionsView",
    "earningsView",
    "withdrawView"
  ].forEach((viewId) => {
    $(viewId)?.classList.toggle("hidden", viewId !== id);
  });
}

function setBusy(button, busy, busyText, normalText) {
  if (!button) return;

  button.disabled = busy;
  button.textContent = busy ? busyText : normalText;
}

function safeText(tag, value, className = "") {
  const node = document.createElement(tag);

  node.textContent = String(value ?? "");

  if (className) {
    node.className = className;
  }

  return node;
}

function recordCard(title, description, meta = []) {
  const card = document.createElement("article");
  card.className = "record-card";

  card.appendChild(safeText("h4", title || "Task"));

  if (description) {
    card.appendChild(safeText("p", description));
  }

  const row = document.createElement("div");
  row.className = "item-meta";

  meta
    .filter((value) => value !== null && value !== undefined && value !== "")
    .forEach((value) => {
      row.appendChild(safeText("span", value, "pill"));
    });

  card.appendChild(row);

  return card;
}

/* LOGIN AND REGISTRATION */

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";

  const registering = authMode === "register";

  $("loginTab")?.classList.toggle("secondary", registering);
  $("registerTab")?.classList.toggle("secondary", !registering);

  $("nameGroup")?.classList.toggle("hidden", !registering);

  if ($("fullName")) {
    $("fullName").required = registering;
  }

  if ($("authTitle")) {
    $("authTitle").textContent = registering
      ? "Create your account"
      : "Welcome back";
  }

  if ($("authSubtitle")) {
    $("authSubtitle").textContent = registering
      ? "Register to start exploring tasks."
      : "Log in to continue to your dashboard.";
  }

  if ($("authSubmit")) {
    $("authSubmit").textContent = registering
      ? "Create account"
      : "Log In";
  }

  message("authMessage", "");
}

async function handleAuth(event) {
  event.preventDefault();

  if (!supabaseClient) {
    message(
      "authMessage",
      "The connection library has not loaded. Refresh the page and check your internet connection.",
      "error"
    );
    return;
  }

  const phone = $("phone").value.trim();
  const password = $("password").value;
  const fullName = $("fullName").value.trim();

  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    message(
      "authMessage",
      "Enter your phone number in international format, for example +254712345678.",
      "error"
    );
    return;
  }

  if (password.length < 8) {
    message(
      "authMessage",
      "Your password must contain at least 8 characters.",
      "error"
    );
    return;
  }

  if (authMode === "register" && fullName.length < 2) {
    message("authMessage", "Enter your full name.", "error");
    return;
  }

  const button = $("authSubmit");

  const normalText = authMode === "register"
    ? "Create account"
    : "Log In";

  setBusy(button, true, "Please wait…", normalText);

  try {
    let result;

    if (authMode === "register") {
      result = await supabaseClient.auth.signUp({
        phone,
        password,
        options: {
          data: {
            full_name: fullName
          }
        }
      });
    } else {
      result = await supabaseClient.auth.signInWithPassword({
        phone,
        password
      });
    }

    if (result.error) {
      throw result.error;
    }

    if (result.data?.user && result.data?.session) {
      await openDashboard(result.data.user);
    } else if (authMode === "register") {
      message(
        "authMessage",
        "Account created. Follow the phone confirmation process if your Supabase project requires it.",
        "success"
      );
    } else {
      message(
        "authMessage",
        "Login completed, but no active session was returned. Check your Supabase phone-auth settings.",
        "error"
      );
    }

  } catch (error) {
    message(
      "authMessage",
      error?.message || "Authentication failed. Please try again.",
      "error"
    );

  } finally {
    setBusy(button, false, "", normalText);
  }
}

/* DASHBOARD */

async function openDashboard(user) {
  if (!user) return;

  currentUser = user;

  showScreen("dashboard");
  showView("dashboardView");

  const displayName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.phone ||
    "Member";

  $("welcomeName").textContent = displayName;
  $("navUser").textContent = user.phone || user.email || "";

  if (dashboardLoading) return;

  dashboardLoading = true;

  try {
    await loadTasks();
    await loadHistory();

  } finally {
    dashboardLoading = false;
  }
}

function completedTaskIds() {
  return new Set(
    currentSubmissions.map((row) => String(row.task_id))
  );
}

function levelIsAvailable(level) {
  if (level === 1) return true;

  const previousTasks = allTasks.filter(
    (task) => Number(task.level_number || 1) === level - 1
  );

  if (previousTasks.length === 0) return false;

  const completed = completedTaskIds();

  return previousTasks.every(
    (task) => completed.has(String(task.id))
  );
}

/* DISPLAY TASKS */

function renderTasks() {
  const list = $("tasksList");

  if (!list) return;

  list.replaceChildren();

  const completed = completedTaskIds();

  for (let level = 1; level <= 6; level++) {

    const tasks = allTasks.filter(
      (task) => Number(task.level_number || 1) === level
    );

    const available = levelIsAvailable(level);

    const completedCount = tasks.filter(
      (task) => completed.has(String(task.id))
    ).length;

    const status = $("level" + level + "Status");

    if (status) {
      status.textContent = available
        ? `${completedCount} of ${tasks.length} tasks completed`
        : "Locked until the previous level is complete";
    }

    list.appendChild(safeText("h3", `Level ${level}`));

    if (tasks.length === 0) {
      list.appendChild(
        safeText("p", "No active tasks in this level yet.", "muted")
      );

      continue;
    }

    tasks.forEach((task) => {

      const card = document.createElement("article");
      card.className = "task-card";

      card.appendChild(
        safeText("h4", task.title || "Available task")
      );

      if (task.description) {
        card.appendChild(
          safeText("p", task.description)
        );
      }

      const meta = document.createElement("div");
      meta.className = "item-meta";

      meta.appendChild(
        safeText("span", `Level ${level}`, "pill")
      );

      meta.appendChild(
        safeText(
          "span",
          `${Array.isArray(task.quiz_questions) ? task.quiz_questions.length : 0} questions`,
          "pill"
        )
      );

      meta.appendChild(
        safeText(
          "span",
          `${Number(task.reward_points || 0)} maximum points`,
          "pill"
        )
      );

      card.appendChild(meta);

      const isCompleted = completed.has(String(task.id));

      const button = safeText(
        "button",
        isCompleted
          ? "Completed"
          : available
            ? "Start Task"
            : "Level Locked"
      );

      button.type = "button";
      button.dataset.action = "start-task";
      button.dataset.taskId = String(task.id);

      button.disabled = isCompleted || !available;

      card.appendChild(button);
      list.appendChild(card);
    });
  }
}

async function loadTasks() {
  const list = $("tasksList");

  if (list) {
    list.replaceChildren(
      safeText("p", "Loading tasks…", "muted")
    );
  }

  if (!supabaseClient) {
    if (list) {
      list.replaceChildren(
        safeText("p", "Supabase is not connected.", "error-text")
      );
    }

    return;
  }

  try {
    const { data, error } = await supabaseClient.rpc(
      "get_earnhub_tasks"
    );

    if (error) {
      throw error;
    }

    allTasks = Array.isArray(data) ? data : [];

    renderTasks();

  } catch (error) {
    if (list) {
      list.replaceChildren(
        safeText(
          "p",
          "Could not load tasks: " +
            (error?.message || "Unknown error"),
          "error-text"
        )
      );
    }
  }
}

/* START QUIZ */

function startTask(task) {
  if (!task) return;

  if (
    !Array.isArray(task.quiz_questions) ||
    task.quiz_questions.length !== 10
  ) {
    message(
      "levelMessage",
      "This task is not ready. It must contain exactly 10 questions.",
      "error"
    );

    return;
  }

  const valid = task.quiz_questions.every((question) =>
    question &&
    typeof question.question === "string" &&
    Array.isArray(question.options) &&
    question.options.length === 4
  );

  if (!valid) {
    message(
      "levelMessage",
      "This task has an incomplete question. Please contact the administrator.",
      "error"
    );

    return;
  }

  activeTask = task;

  $("quizTitle").textContent = task.title || "Task questions";

  $("quizDescription").textContent =
    task.description ||
    "Choose one answer for each question. You can take your time.";

  $("quizProgress").textContent = "10 questions • No deadline";

  const container = $("questionsContainer");

  container.replaceChildren();

  task.quiz_questions.forEach((question, questionIndex) => {

    const fieldset = document.createElement("fieldset");
    fieldset.className = "question-card";

    const legend = document.createElement("legend");

    legend.textContent =
      `${questionIndex + 1}. ${question.question}`;

    fieldset.appendChild(legend);

    question.options.forEach((option, optionIndex) => {

      const label = document.createElement("label");
      label.className = "option-label";

      const input = document.createElement("input");

      input.type = "radio";
      input.name = `question_${questionIndex}`;
      input.value = String(optionIndex);
      input.required = true;

      label.append(
        input,
        safeText("span", option)
      );

      fieldset.appendChild(label);
    });

    container.appendChild(fieldset);
  });

  message("quizMessage", "");

  $("quizPanel").classList.remove("hidden");
  $("resultPanel").classList.add("hidden");

  $("quizPanel").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

/* SUBMIT QUIZ */

async function handleQuizSubmit(event) {
  event.preventDefault();

  if (!activeTask || submittingQuiz) return;

  if (!supabaseClient) {
    message(
      "quizMessage",
      "Supabase is not connected. Refresh and try again.",
      "error"
    );

    return;
  }

  const answers = [];

  for (let index = 0; index < 10; index++) {

    const selected = document.querySelector(
      `input[name="question_${index}"]:checked`
    );

    if (!selected) {
      message(
        "quizMessage",
        `Please answer question ${index + 1} before submitting.`,
        "error"
      );

      return;
    }

    answers.push(Number(selected.value));
  }

  submittingQuiz = true;

  const button = $("submitQuizBtn");

  setBusy(button, true, "Submitting…", "Submit Task");

  try {

    const { data, error } = await supabaseClient.rpc(
      "submit_earnhub_quiz",
      {
        p_task_id: String(activeTask.id),
        p_answers: answers
      }
    );

    if (error) {
      throw error;
    }

    if (!data) {
      throw new Error("The server did not return the quiz result.");
    }

    showResult(data);

    await loadTasks();
    await loadHistory();

  } catch (error) {

    message(
      "quizMessage",
      error?.message || "Could not submit this task.",
      "error"
    );

  } finally {

    submittingQuiz = false;

    setBusy(button, false, "", "Submit Task");
  }
}

/* SHOW RESULTS */

function showResult(result) {
  const details = $("resultDetails");

  details.replaceChildren();

  const rows = [
    ["Total questions", result.total_questions],
    ["Correct answers", result.correct_answers],
    ["Incorrect answers", result.incorrect_answers],
    ["Final score", `${result.score_percent}%`],
    ["Points earned", result.reward_points]
  ];

  rows.forEach(([label, value]) => {

    const paragraph = document.createElement("p");

    paragraph.append(
      safeText("strong", label + ": "),
      document.createTextNode(String(value ?? "—"))
    );

    details.appendChild(paragraph);
  });

  $("quizPanel").classList.add("hidden");
  $("resultPanel").classList.remove("hidden");

  $("resultPanel").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });

  activeTask = null;
}

/* TASK HISTORY AND POINTS */

async function loadHistory() {
  if (!currentUser || !supabaseClient) return;

  try {

    const [submissionResult, earningResult] = await Promise.all([

      supabaseClient
        .from("quiz_submissions")
        .select("*")
        .order("submitted_at", { ascending: false }),

      supabaseClient
        .from("quiz_earnings")
        .select("*")
        .order("created_at", { ascending: false })

    ]);

    if (submissionResult.error) {

      currentSubmissions = [];

      $("submissionsList").replaceChildren(
        safeText(
          "p",
          submissionResult.error.message,
          "error-text"
        )
      );

    } else {

      currentSubmissions = submissionResult.data || [];

      const historyBox = $("submissionsList");

      historyBox.replaceChildren();

      if (currentSubmissions.length === 0) {

        historyBox.appendChild(
          safeText("p", "No completed tasks yet.", "muted")
        );

      } else {

        currentSubmissions.forEach((row) => {

          historyBox.appendChild(
            recordCard(
              row.task_title,
              `Score: ${row.score_percent}%`,
              [
                `Level ${row.level_number}`,
                `${row.correct_answers}/${row.total_questions} correct`,
                `${row.reward_points} points`,
                row.submitted_at
                  ? new Date(row.submitted_at).toLocaleString()
                  : ""
              ]
            )
          );

        });
      }
    }

    if (earningResult.error) {

      $("earningsList").replaceChildren(
        safeText(
          "p",
          earningResult.error.message,
          "error-text"
        )
      );

      $("balance").textContent = "0.00";
      $("earningsTotal").textContent = "0.00";

    } else {

      const earnings = earningResult.data || [];

      const total = earnings.reduce(
        (sum, row) => sum + Number(row.points || 0),
        0
      );

      $("balance").textContent = total.toFixed(2);
      $("earningsTotal").textContent = total.toFixed(2);

      const earningsBox = $("earningsList");

      earningsBox.replaceChildren();

      if (earnings.length === 0) {

        earningsBox.appendChild(
          safeText("p", "No points earned yet.", "muted")
        );

      } else {

        earnings.forEach((row) => {

          earningsBox.appendChild(
            recordCard(
              row.task_title,
              `+${row.points} points`,
              [
                row.created_at
                  ? new Date(row.created_at).toLocaleString()
                  : ""
              ]
            )
          );

        });
      }
    }

    renderTasks();

  } catch (error) {

    message(
      "dashboardMessage",
      "Could not load account history: " +
        (error?.message || "Unknown error"),
      "error"
    );
  }
}

/* LOG OUT */

async function logOut() {
  if (!supabaseClient) return;

  const button = $("logoutBtn");

  setBusy(button, true, "Logging out…", "Log Out");

  try {

    const { error } = await supabaseClient.auth.signOut();

    if (error) {
      throw error;
    }

    currentUser = null;
    allTasks = [];
    currentSubmissions = [];
    activeTask = null;

    showScreen("auth");
    setAuthMode("login");

    $("authForm").reset();

  } catch (error) {

    message(
      "dashboardMessage",
      error?.message || "Could not log out.",
      "error"
    );

  } finally {

    setBusy(button, false, "", "Log Out");
  }
}

/* ALL BUTTON CLICK HANDLING
   This delegated handler also works for task buttons created later. */

function handleDocumentClick(event) {

  const button = event.target.closest("button");

  if (!button || button.disabled) return;

  switch (button.id) {

    case "loginTab":
      setAuthMode("login");
      break;

    case "registerTab":
      setAuthMode("register");
      break;

    case "dashboardBtn":
      showView("dashboardView");
      break;

    case "tasksBtn":
      showView("tasksView");
      break;

    case "submissionsBtn":
      showView("submissionsView");
      break;

    case "earningsBtn":
      showView("earningsView");
      break;

    case "withdrawBtn":
      showView("withdrawView");
      break;

    case "refreshBtn":
      Promise.all([
        loadTasks(),
        loadHistory()
      ]).then(() => {
        message(
          "dashboardMessage",
          "Dashboard refreshed.",
          "success"
        );
      });
      break;

    case "logoutBtn":
      logOut();
      break;

    case "cancelQuizBtn":
      activeTask = null;
      $("quizPanel").classList.add("hidden");
      message("quizMessage", "");
      break;

    case "closeResultBtn":
      $("resultPanel").classList.add("hidden");
      showView("tasksView");
      break;

    default:

      if (button.dataset.action === "start-task") {

        const task = allTasks.find(
          (item) =>
            String(item.id) === String(button.dataset.taskId)
        );

        startTask(task);
      }
  }
}

/* INITIALIZE APPLICATION */

function initialize() {

  if (window.__earnhubInitialized) return;

  window.__earnhubInitialized = true;

  document.addEventListener(
    "click",
    handleDocumentClick
  );

  $("authForm")?.addEventListener(
    "submit",
    handleAuth
  );

  $("quizForm")?.addEventListener(
    "submit",
    handleQuizSubmit
  );

  setAuthMode("login");

  if (
    !window.supabase ||
    typeof window.supabase.createClient !== "function"
  ) {

    showScreen("auth");

    message(
      "authMessage",
      "Supabase library did not load. Check your internet connection, then refresh the page.",
      "error"
    );

    return;
  }

  try {

    supabaseClient = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY
    );

  } catch (error) {

    showScreen("auth");

    message(
      "authMessage",
      "Could not start Supabase: " +
        (error?.message || "Unknown error"),
      "error"
    );

    return;
  }

  supabaseClient.auth.getSession()

    .then(({ data, error }) => {

      if (error) {
        throw error;
      }

      if (data?.session?.user) {

        openDashboard(data.session.user);

      } else {

        showScreen("auth");
      }
    })

    .catch((error) => {

      showScreen("auth");

      message(
        "authMessage",
        "Could not check your session: " +
          (error?.message || "Unknown error"),
        "error"
      );
    });

  supabaseClient.auth.onAuthStateChange(
    (event, session) => {

      if (event === "SIGNED_OUT") {

        currentUser = null;
        showScreen("auth");

      } else if (
        event === "SIGNED_IN" &&
        session?.user &&
        currentUser?.id !== session.user.id
      ) {

        openDashboard(session.user);
      }
    }
  );
}

if (document.readyState === "loading") {

  document.addEventListener(
    "DOMContentLoaded",
    initialize,
    { once: true }
  );

} else {

  initialize();
}

window.addEventListener("error", (event) => {
  console.error(
    "EarnHub application error:",
    event.error || event.message
  );
});

window.addEventListener("unhandledrejection", (event) => {
  console.error(
    "EarnHub background error:",
    event.reason
  );
});
async function openDashboard(user) {
  if (!user) return;

  currentUser = user;
  showScreen("dashboard");

  // Show the task levels as soon as the user logs in.
  showView("tasksView");

  const displayName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.phone ||
    "Member";

  $("welcomeName").textContent = displayName;
  $("navUser").textContent = user.phone || user.email || "";

  if (dashboardLoading) return;
  dashboardLoading = true;

  try {
    await loadTasks();
    await loadHistory();
  } finally {
    dashboardLoading = false;
  }
}
async function loadTasks() {
  const list = $("tasksList");

  if (list) {
    list.replaceChildren(
      safeText("p", "Loading tasks…", "muted")
    );
  }

  if (!supabaseClient) {
    if (list) {
      list.replaceChildren(
        safeText("p", "Supabase is not connected.", "error-text")
      );
    }
    return;
  }

  try {
    const { data, error } = await supabaseClient.rpc(
      "get_earnhub_tasks"
    );

    if (error) throw error;

    allTasks = Array.isArray(data) ? data : [];

    if (allTasks.length === 0) {
      list?.replaceChildren(
        safeText(
          "p",
          "No tasks came back from Supabase. Run the EarnHub setup SQL and confirm it adds six active level tasks.",
          "error-text"
        )
      );
      return;
    }

    renderTasks();
  } catch (error) {
    if (list) {
      list.replaceChildren(
        safeText(
          "p",
          "Could not load tasks: " +
            (error?.message || "Unknown error"),
          "error-text"
        )
      );
    }
  }
}
