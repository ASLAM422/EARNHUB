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
