// The rules of the list. No page access here, so Node can test it.
// Every function returns a new array and leaves the old one alone.
globalThis.Todo = {
  add(tasks, text, id) {
    const clean = text.trim().replace(/\s+/g, " ");
    if (clean === "") return { tasks, error: "Write something first." };
    if (clean.length > 120) return { tasks, error: "Keep it under 120 characters." };
    const exists = tasks.some((task) => !task.done && task.text.toLowerCase() === clean.toLowerCase());
    if (exists) return { tasks, error: "That task is already on the list." };
    return { tasks: [...tasks, { id, text: clean, done: false }], error: "" };
  },

  toggle(tasks, id) {
    return tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task));
  },

  remove(tasks, id) {
    return tasks.filter((task) => task.id !== id);
  },

  filter(tasks, which) {
    if (which === "open") return tasks.filter((task) => !task.done);
    if (which === "done") return tasks.filter((task) => task.done);
    return tasks;
  },

  summary(tasks) {
    const open = tasks.filter((task) => !task.done).length;
    if (tasks.length === 0) return "Nothing here yet.";
    if (open === 0) return "All done.";
    return `${open} of ${tasks.length} still open`;
  },

  // Saved data can be missing, broken or edited by hand, so check it.
  parse(json) {
    try {
      const data = JSON.parse(json);
      if (!Array.isArray(data)) return [];
      return data.filter(
        (task) =>
          task !== null &&
          typeof task === "object" &&
          typeof task.id === "string" &&
          typeof task.text === "string" &&
          typeof task.done === "boolean",
      );
    } catch {
      return [];
    }
  },
};
