const LAST_VIEWED_LESSON_KEY = "stageCue.lastViewedLesson.v1";

const elements = {
  addStageButton: document.querySelector("#addStageButton"),
  stageList: document.querySelector("#stageList"),
  emptyState: document.querySelector("#emptyState"),
  stageCount: document.querySelector("#stageCount"),
  totalMinutes: document.querySelector("#totalMinutes"),
  lessonTitleInput: document.querySelector("#lessonTitle"),
  saveButton: document.querySelector("#saveButton"),
  saveStatus: document.querySelector("#saveStatus"),
  saveDialog: document.querySelector("#saveDialog"),
  saveSummary: document.querySelector("#saveSummary"),
  saveDestination: document.querySelector("#saveDestination"),
  stageTemplate: document.querySelector("#stageTemplate"),
};

let dirty = false;
let currentLessonId = null;
let lessons = [];
let pendingSave = null;

function parseFieldNumber(input) {
  if (!input || input.value.trim() === "") return 0;
  const value = Number(input.value);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function collectStages() {
  return Array.from(elements.stageList.querySelectorAll(".editor-stage")).map((article) => {
    const title = article.querySelector('[data-field="title"]');
    const minutes = article.querySelector('[data-field="minutes"]');
    const seconds = article.querySelector('[data-field="seconds"]');
    const notes = article.querySelector('[data-field="notes"]');

    return {
      article,
      title,
      minutes,
      seconds,
      notes,
      titleValue: title.value.trim(),
      minutesValue: parseFieldNumber(minutes),
      secondsValue: parseFieldNumber(seconds),
      notesValue: notes.value,
    };
  });
}

function totalSecondsFor(stages) {
  return stages.reduce(
    (sum, stage) => sum + Math.round(stage.minutesValue * 60) + Math.round(stage.secondsValue),
    0,
  );
}

function formatTotalMinutes(totalSeconds) {
  if (!totalSeconds) return "0 min";
  const minutes = Math.round((totalSeconds / 60) * 10) / 10;
  return `${minutes} min`;
}

function setDirty(nextDirty) {
  dirty = nextDirty;
  elements.saveButton.disabled = !dirty;
  if (dirty) {
    elements.saveStatus.textContent = "";
  }
}

function rememberLesson(id) {
  try {
    window.localStorage.setItem(LAST_VIEWED_LESSON_KEY, id);
  } catch {
    // Saving still works when browser storage is unavailable.
  }
}

function updateStageNumbers() {
  const stages = elements.stageList.querySelectorAll(".editor-stage");
  stages.forEach((stage, index) => {
    const label = stage.querySelector(".editor-stage__number");
    const remove = stage.querySelector(".editor-stage__remove");
    const number = String(index + 1).padStart(2, "0");
    label.textContent = `Stage ${number}`;
    if (remove) {
      remove.setAttribute("aria-label", `Remove stage ${index + 1}`);
    }
  });
}

function updateSummary() {
  const stages = collectStages();
  const totalSeconds = totalSecondsFor(stages);

  elements.stageCount.textContent = String(stages.length);
  elements.totalMinutes.textContent = formatTotalMinutes(totalSeconds);
  elements.emptyState.hidden = stages.length > 0;
}

function createStage(stage = {}) {
  const fragment = elements.stageTemplate.content.cloneNode(true);
  const article = fragment.querySelector(".editor-stage");

  article.querySelector('[data-field="title"]').value = stage.title || "";
  article.querySelector('[data-field="minutes"]').value =
    stage.minutes == null ? 0 : stage.minutes;
  article.querySelector('[data-field="seconds"]').value =
    stage.seconds == null ? 0 : stage.seconds;
  article.querySelector('[data-field="notes"]').value = stage.notes || "";

  elements.stageList.append(fragment);
  updateStageNumbers();
  updateSummary();
  return article;
}

function addStage() {
  const article = createStage({ minutes: 0, seconds: 0 });
  setDirty(true);
  article.querySelector('[data-field="title"]').focus();
}

function clearValidation() {
  elements.lessonTitleInput.removeAttribute("aria-invalid");
  elements.stageList
    .querySelectorAll('[aria-invalid="true"]')
    .forEach((field) => field.removeAttribute("aria-invalid"));
}

function validateForm() {
  clearValidation();
  const errors = [];
  let firstInvalid = null;

  const flag = (input, message) => {
    if (input) input.setAttribute("aria-invalid", "true");
    if (!firstInvalid && input) firstInvalid = input;
    if (!errors.includes(message)) errors.push(message);
  };

  const titleInput = elements.lessonTitleInput;
  const title = titleInput.value.trim().replace(/\s+/g, " ");

  if (!title) {
    flag(titleInput, "Enter a title for the lesson before saving.");
  } else {
    const normalized = title.toLocaleLowerCase();
    const duplicate = lessons.find(
      (lesson) => lesson.id !== currentLessonId && lesson.title.trim().toLocaleLowerCase() === normalized,
    );
    if (duplicate) {
      flag(titleInput, `A lesson titled "${duplicate.title}" already exists.`);
    }
  }

  const stages = collectStages();

  if (stages.length === 0) {
    errors.push("Add at least one stage before saving.");
  }

  stages.forEach((stage, index) => {
    const number = index + 1;

    if (!stage.titleValue) {
      flag(stage.title, `Give stage ${number} a name.`);
    }

    const rawMinutes = stage.minutes.value.trim();
    const minutes = rawMinutes === "" ? 0 : Number(rawMinutes);
    if (
      rawMinutes !== "" &&
      (!Number.isFinite(minutes) || minutes < 0 || !Number.isInteger(minutes))
    ) {
      flag(stage.minutes, `Minutes for stage ${number} must be a whole number of 0 or more.`);
    }

    const rawSeconds = stage.seconds.value.trim();
    const seconds = rawSeconds === "" ? 0 : Number(rawSeconds);
    if (
      rawSeconds !== "" &&
      (!Number.isFinite(seconds) ||
        seconds < 0 ||
        seconds > 59 ||
        !Number.isInteger(seconds))
    ) {
      flag(stage.seconds, `Seconds for stage ${number} must be a whole number from 0 to 59.`);
    }

    const durationSeconds =
      Math.round((Number.isFinite(minutes) ? minutes : 0) * 60) +
      Math.round(Number.isFinite(seconds) ? seconds : 0);
    if (durationSeconds <= 0) {
      flag(stage.minutes, `Give stage ${number} a duration longer than 0 seconds.`);
    }
  });

  if (errors.length > 0) {
    elements.saveStatus.textContent = errors[0];
    if (firstInvalid) {
      firstInvalid.focus();
    } else {
      elements.addStageButton.focus();
    }
    return null;
  }

  return {
    title,
    stages: stages.map((stage) => ({
      title: stage.titleValue,
      minutes: stage.minutes.value.trim() === "" ? 0 : Number(stage.minutes.value),
      seconds: stage.seconds.value.trim() === "" ? 0 : Number(stage.seconds.value),
      notes: stage.notesValue,
    })),
  };
}

function openSaveDialog() {
  const formData = validateForm();
  if (!formData) return;

  const totalSeconds = formData.stages.reduce(
    (sum, stage) => sum + stage.minutes * 60 + stage.seconds,
    0,
  );
  const stageLabel = `${formData.stages.length} ${
    formData.stages.length === 1 ? "stage" : "stages"
  }`;
  const summary = `Save "${formData.title}" with ${stageLabel} and a total of ${formatTotalMinutes(
    totalSeconds,
  )}?`;

  elements.saveSummary.textContent = summary;
  elements.saveDestination.textContent = currentLessonId
    ? "This updates the current lesson and replaces its saved notes."
    : "This creates a new lesson folder under lessons/.";
  pendingSave = formData;

  if (typeof elements.saveDialog.showModal === "function") {
    elements.saveDialog.showModal();
  } else if (window.confirm(summary)) {
    saveLesson(pendingSave);
    pendingSave = null;
  } else {
    pendingSave = null;
  }
}

async function refreshLessonList() {
  try {
    lessons = await fetchLessonList();
  } catch {
    // Keep the existing list if it cannot be refreshed.
  }
}

async function fetchLessonList() {
  const response = await fetch("/api/lessons", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`The server returned ${response.status}.`);
  }
  const data = await response.json();
  return Array.isArray(data?.lessons) ? data.lessons : [];
}

async function saveLesson(formData) {
  if (!formData) return;

  const payload = {
    id: currentLessonId || undefined,
    title: formData.title,
    unit: "seconds",
    timers: formData.stages.map((stage) => ({
      title: stage.title,
      description: stage.notes.replace(/\r\n?/g, "\n"),
      durationSeconds: stage.minutes * 60 + stage.seconds,
    })),
  };

  try {
    const response = await fetch("/api/lessons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 409) {
        await refreshLessonList();
      }
      elements.saveStatus.textContent = result.error || "Could not save the lesson.";
      if (response.status === 409) {
        elements.lessonTitleInput.setAttribute("aria-invalid", "true");
        elements.lessonTitleInput.focus();
      }
      return;
    }

    const savedId = result?.lesson?.id;
    if (savedId) {
      currentLessonId = savedId;
      elements.lessonTitleInput.value = formData.title;
      rememberLesson(savedId);
      try {
        window.history.replaceState(null, "", `editor.html?id=${encodeURIComponent(savedId)}`);
      } catch {
        // URL updates are optional.
      }
    }

    await refreshLessonList();
    setDirty(false);
    elements.saveStatus.textContent = "Lesson saved.";
  } catch (error) {
    elements.saveStatus.textContent = `Could not save the lesson: ${error.message}`;
  }
}

async function stagesFromTimers(timers) {
  return Promise.all(
    (Array.isArray(timers) ? timers : []).map(async (timer) => {
      const durationSeconds = Math.max(0, Math.round(Number(timer?.durationSeconds) || 0));
      let notes = typeof timer?.notes === "string" ? timer.notes : null;

      if (notes === null) {
        const description = String(timer?.description || "").trim();
        if (/\.(txt|md)$/i.test(description)) {
          try {
            const response = await fetch(description, { cache: "no-store" });
            notes = response.ok ? await response.text() : "";
          } catch {
            notes = "";
          }
        } else {
          notes = description;
        }
      }

      return {
        title: String(timer?.title || ""),
        minutes: Math.floor(durationSeconds / 60),
        seconds: durationSeconds % 60,
        notes,
      };
    }),
  );
}

async function loadLessonIntoEditor(id) {
  const response = await fetch(`/api/lessons/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });

  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `The server returned ${response.status}.`);
  }

  const data = await response.json();
  currentLessonId = String(data.id || id);
  elements.lessonTitleInput.value = String(data.title || data.lesson || "");
  elements.stageList.replaceChildren();

  const stages = await stagesFromTimers(data.timers);
  stages.forEach((stage) => createStage(stage));

  rememberLesson(currentLessonId);
  try {
    window.history.replaceState(null, "", `editor.html?id=${encodeURIComponent(currentLessonId)}`);
  } catch {
    // URL updates are optional.
  }

  updateSummary();
  setDirty(false);
}

function startNewLesson() {
  currentLessonId = null;
  elements.lessonTitleInput.value = "";
  elements.stageList.replaceChildren();
  updateSummary();
  setDirty(false);
}

async function init() {
  try {
    lessons = await fetchLessonList();
  } catch (error) {
    lessons = [];
    elements.saveStatus.textContent = `Could not load lessons: ${error.message}`;
  }

  const params = new URLSearchParams(window.location.search);
  const isNew = params.get("new") === "1";

  if (isNew) {
    startNewLesson();
    elements.lessonTitleInput.focus();
    return;
  }

  let requestedId = params.get("id");
  if (!requestedId) {
    try {
      requestedId = window.localStorage.getItem(LAST_VIEWED_LESSON_KEY);
    } catch {
      requestedId = null;
    }
  }

  if (!requestedId || !lessons.some((lesson) => lesson.id === requestedId)) {
    requestedId = lessons[0]?.id || null;
  }

  if (requestedId) {
    try {
      await loadLessonIntoEditor(requestedId);
      return;
    } catch (error) {
      elements.saveStatus.textContent = `Could not load the lesson: ${error.message}`;
    }
  }

  startNewLesson();
  elements.lessonTitleInput.focus();
}

elements.addStageButton.addEventListener("click", addStage);

elements.lessonTitleInput.addEventListener("input", () => {
  elements.lessonTitleInput.removeAttribute("aria-invalid");
  setDirty(true);
});

elements.stageList.addEventListener("input", () => {
  updateSummary();
  setDirty(true);
});

elements.stageList.addEventListener("click", (event) => {
  const removeButton = event.target.closest(".editor-stage__remove");
  if (!removeButton) return;

  const article = removeButton.closest(".editor-stage");
  if (!article) return;

  article.remove();
  updateStageNumbers();
  updateSummary();
  setDirty(true);
});

elements.saveButton.addEventListener("click", openSaveDialog);

elements.saveDialog.addEventListener("close", () => {
  if (elements.saveDialog.returnValue === "confirm") {
    saveLesson(pendingSave);
  }
  pendingSave = null;
  elements.saveDialog.returnValue = "";
});

init();
