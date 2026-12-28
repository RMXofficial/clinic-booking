// Connects the rules in todo.js to the page.
const STORAGE_KEY = "todo-tasks";
const form = document.querySelector("#add-form");
const input = document.querySelector("#new-task");
const error = document.querySelector("#error");
const filters = document.querySelector("#filters");
const list = document.querySelector("#list");
const summary = document.querySelector("#summary");

let tasks = Todo.parse(localStorage.getItem(STORAGE_KEY));

function save(next) {
  tasks = next;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  render();
}

function render() {
  const which = filters.querySelector("input:checked").value;
  list.replaceChildren(...Todo.filter(tasks, which).map(createItem));
  summary.textContent = Todo.summary(tasks);
}

function createItem(task) {
  const item = document.createElement("li");
  const label = document.createElement("label");
  const checkbox = document.createElement("input");
  const text = document.createElement("span");
  const remove = document.createElement("button");

  checkbox.type = "checkbox";
  checkbox.checked = task.done;
  checkbox.dataset.id = task.id;
  text.textContent = task.text; // textContent, so typed HTML stays text
  remove.type = "button";
  remove.textContent = "Delete";
  remove.setAttribute("aria-label", `Delete ${task.text}`);

  // render() rebuilds the list, so put the keyboard focus back afterwards.
  checkbox.addEventListener("change", () => {
    save(Todo.toggle(tasks, task.id));
    (list.querySelector(`[data-id="${task.id}"]`) ?? input).focus();
  });
  remove.addEventListener("click", () => {
    save(Todo.remove(tasks, task.id));
    input.focus();
  });

  label.append(checkbox, text);
  item.append(label, remove);
  return item;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const id = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const result = Todo.add(tasks, input.value, id);
  error.textContent = result.error;
  if (result.error) {
    input.setAttribute("aria-invalid", "true");
  } else {
    input.removeAttribute("aria-invalid");
    input.value = "";
    save(result.tasks);
  }
  input.focus();
});

filters.addEventListener("change", render);
render();
