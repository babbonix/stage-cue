const COLOR_STOPS = [
  { at: 100, rgb: [30, 154, 91] },
  { at: 50, rgb: [213, 162, 26] },
  { at: 25, rgb: [221, 104, 30] },
  { at: 10, rgb: [197, 58, 44] },
  { at: 0, rgb: [124, 31, 24] },
];

const STATUS_LABELS = {
  running: "Running",
  paused: "Paused",
  done: "Done",
  ready: "Ready",
  upcoming: "Up next",
};

const LAST_VIEWED_LESSON_KEY = "stageCue.lastViewedLesson.v1";

const elements = {
  startButton: document.querySelector("#startButton"),
  resetButton: document.querySelector("#resetButton"),
  lessonSelect: document.querySelector("#lessonSelect"),
  editLessonLink: document.querySelector("#editLessonLink"),
  stages: document.querySelector("#stages"),
  lessonStatus: document.querySelector("#lessonStatus"),
  lessonStatusText: document.querySelector("#lessonStatusText"),
  currentClock: document.querySelector("#currentClock"),
  currentStageName: document.querySelector("#currentStageName"),
  currentBar: document.querySelector("#currentBar"),
  currentBarFill: document.querySelector("#currentBarFill"),
  currentPlanned: document.querySelector("#currentPlanned"),
  currentPercent: document.querySelector("#currentPercent"),
  totalClock: document.querySelector("#totalClock"),
  totalBar: document.querySelector("#totalBar"),
  totalBarFill: document.querySelector("#totalBarFill"),
  totalElapsed: document.querySelector("#totalElapsed"),
  totalPercent: document.querySelector("#totalPercent"),
  resetDialog: document.querySelector("#resetDialog"),
};

const state = {
  status: "idle",
  currentIndex: 0,
  lastTick: 0,
  intervalId: null,
};

let timers = [];
let stageViews = [];
let totalDurationMs = 0;
let currentLessonId = "";

function formatClock(milliseconds, withHours) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (withHours || hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatSpoken(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [];

  if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  if (minutes) parts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
  if (seconds || parts.length === 0) {
    parts.push(`${seconds} ${seconds === 1 ? "second" : "seconds"}`);
  }

  return parts.join(" ");
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function colorForPercent(percent) {
  const value = clamp(percent, 0, 100);

  for (let index = 0; index < COLOR_STOPS.length - 1; index += 1) {
    const upper = COLOR_STOPS[index];
    const lower = COLOR_STOPS[index + 1];

    if (value <= upper.at && value >= lower.at) {
      const span = upper.at - lower.at;
      const progress = span === 0 ? 0 : (upper.at - value) / span;
      const channels = upper.rgb.map((channel, channelIndex) =>
        Math.round(channel + (lower.rgb[channelIndex] - channel) * progress),
      );
      return `rgb(${channels.join(", ")})`;
    }
  }

  return `rgb(${COLOR_STOPS[0].rgb.join(", ")})`;
}

async function loadDescription(rawDescription) {
  if (Array.isArray(rawDescription)) {
    return rawDescription.map((line) => String(line)).join("\n");
  }

  if (typeof rawDescription !== "string" || rawDescription === "") {
    return "";
  }

  const value = rawDescription.trim();

  if (/\.(txt|md)$/i.test(value)) {
    const response = await fetch(value, { cache: "no-store" });

    if (!response.ok) {
      throw new Error(`Could not load notes file "${value}" (${response.status}).`);
    }

    return (await response.text()).replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  }

  return rawDescription;
}

async function normalizeTimer(item, index) {
  const rawSeconds =
    item?.durationSeconds ??
    item?.duration ??
    item?.seconds ??
    (item?.minutes != null ? Number(item.minutes) * 60 : Number.NaN);

  return {
    title: String(item?.title || `Stage ${index + 1}`),
    description: await loadDescription(item?.description),
    durationMs: Number.isFinite(Number(rawSeconds)) ? Math.round(Number(rawSeconds) * 1000) : 0,
    remainingMs: 0,
  };
}

function pluralStages(count) {
  return `${count} ${count === 1 ? "stage" : "stages"}`;
}

function createChevron() {
  const wrapper = document.createElement("span");
  wrapper.className = "stage__chevron";
  wrapper.setAttribute("aria-hidden", "true");
  wrapper.innerHTML =
    '<svg viewBox="0 0 12 8" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 1.5L6 6.5L11 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg>';
  return wrapper;
}

function createBar(className, label) {
  const bar = document.createElement("div");
  bar.className = `bar ${className}`.trim();
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", label);
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", "100");

  const fill = document.createElement("span");
  fill.className = "bar__fill";
  bar.append(fill);

  [50, 25, 10].forEach((position) => {
    const tick = document.createElement("span");
    tick.className = "bar__tick";
    tick.style.left = `${position}%`;
    tick.setAttribute("aria-hidden", "true");
    bar.append(tick);
  });

  return { bar, fill };
}

function buildStageView(timer, index) {
  const section = document.createElement("section");
  section.className = "stage";
  section.dataset.index = String(index);
  section.dataset.status = "upcoming";
  section.setAttribute("aria-labelledby", `stage-title-${index}`);

  const head = document.createElement("button");
  head.type = "button";
  head.className = "stage__head";
  head.setAttribute("aria-expanded", "true");
  head.setAttribute("aria-controls", `stage-body-${index}`);

  const indexEl = document.createElement("span");
  indexEl.className = "stage__index";
  indexEl.textContent = String(index + 1).padStart(2, "0");

  const identity = document.createElement("span");
  identity.className = "stage__identity";

  const title = document.createElement("span");
  title.className = "stage__title";
  title.id = `stage-title-${index}`;
  title.textContent = timer.title;

  const statusEl = document.createElement("span");
  statusEl.className = "stage__status";
  statusEl.textContent = "Up next";

  identity.append(title, statusEl);

  const clock = document.createElement("span");
  clock.className = "stage__clock";
  clock.textContent = formatClock(timer.durationMs, timer.durationMs >= 3600000);

  head.append(indexEl, identity, clock, createChevron());

  const body = document.createElement("div");
  body.className = "stage__body";
  body.id = `stage-body-${index}`;
  body.setAttribute("aria-hidden", "false");

  const bodyInner = document.createElement("div");
  bodyInner.className = "stage__body-inner";

  const description = document.createElement("div");
  description.className = "stage__desc";
  description.textContent = timer.description;

  const barWrap = document.createElement("div");
  barWrap.className = "stage__bar-wrap";

  const { bar, fill } = createBar("stage__bar", `${timer.title} remaining`);
  const meta = document.createElement("div");
  meta.className = "stage__bar-meta";

  const planned = document.createElement("span");
  planned.textContent = `Planned ${formatClock(timer.durationMs, timer.durationMs >= 3600000)}`;

  const percent = document.createElement("span");
  percent.textContent = "100% remaining";

  meta.append(planned, percent);
  barWrap.append(bar, meta);
  bodyInner.append(description, barWrap);
  body.append(bodyInner);

  const rail = document.createElement("div");
  rail.className = "stage__rail";
  rail.setAttribute("aria-hidden", "true");
  const railFill = document.createElement("span");
  rail.append(railFill);

  section.append(head, body, rail);

  return {
    section,
    head,
    body,
    statusEl,
    clock,
    bar,
    fill,
    percent,
    railFill,
  };
}

function renderStages() {
  const fragment = document.createDocumentFragment();
  stageViews = timers.map((timer, index) => {
    const view = buildStageView(timer, index);
    fragment.append(view.section);
    return view;
  });

  elements.stages.replaceChildren(fragment);
}

function toggleStage(section) {
  const collapsed = section.classList.toggle("is-collapsed");
  const head = section.querySelector(".stage__head");
  const body = section.querySelector(".stage__body");

  head.setAttribute("aria-expanded", String(!collapsed));
  body.setAttribute("aria-hidden", String(collapsed));
  body.inert = collapsed;
}

function stageStatusFor(index) {
  if (state.status === "complete") return "done";
  if (index < state.currentIndex) return "done";
  if (index > state.currentIndex) return "upcoming";
  if (state.status === "running") return "running";
  if (state.status === "paused") return "paused";
  return "ready";
}

function lessonStatusCopy() {
  if (!timers.length) return "Waiting";
  if (state.status === "running") {
    return `Stage ${state.currentIndex + 1} of ${timers.length}`;
  }
  if (state.status === "paused") {
    return `Paused at stage ${state.currentIndex + 1} of ${timers.length}`;
  }
  if (state.status === "complete") return "Lesson complete";
  return `Ready, ${pluralStages(timers.length)}`;
}

function syncStartButton() {
  const labels = {
    idle: "Start lesson",
    running: "Pause",
    paused: "Resume",
    complete: "Lesson complete",
  };

  elements.startButton.textContent = labels[state.status];
  elements.startButton.disabled = state.status === "complete";
}

function render() {
  document.body.dataset.lessonState = state.status;
  elements.lessonStatusText.textContent = lessonStatusCopy();
  syncStartButton();

  const remainingMs = timers.reduce((sum, timer) => sum + Math.max(0, timer.remainingMs), 0);
  const elapsedMs = totalDurationMs - remainingMs;
  const totalPercent = totalDurationMs ? (remainingMs / totalDurationMs) * 100 : 0;
  const showHours = totalDurationMs >= 3600000;

  const currentTimer = timers[state.currentIndex];
  const currentRemainingMs = currentTimer ? Math.max(0, currentTimer.remainingMs) : 0;
  const currentTitle = currentTimer ? currentTimer.title : "Lesson complete";

  elements.currentStageName.textContent = currentTitle;
  elements.currentStageName.title = currentTitle;
  elements.currentClock.textContent = formatClock(
    currentRemainingMs,
    currentTimer ? currentTimer.durationMs >= 3600000 : false,
  );
  elements.currentClock.setAttribute(
    "aria-label",
    `${formatSpoken(currentRemainingMs)} remaining in ${currentTitle}`,
  );

  const currentDurationMs = currentTimer ? currentTimer.durationMs : 0;
  const stagePercent = currentDurationMs
    ? (currentRemainingMs / currentDurationMs) * 100
    : 0;

  elements.currentBarFill.style.width = `${stagePercent}%`;
  elements.currentBarFill.style.backgroundColor = colorForPercent(stagePercent);
  elements.currentBar.setAttribute("aria-valuenow", String(Math.round(stagePercent)));
  elements.currentBar.setAttribute(
    "aria-valuetext",
    `${formatSpoken(currentRemainingMs)} remaining in ${currentTitle}`,
  );
  elements.currentPlanned.textContent = `Planned ${formatClock(
    currentDurationMs,
    currentDurationMs >= 3600000,
  )}`;
  elements.currentPercent.textContent = `${Math.round(stagePercent)}% remaining`;

  elements.totalClock.textContent = formatClock(remainingMs, showHours);
  elements.totalClock.setAttribute("aria-label", `${formatSpoken(remainingMs)} remaining in the lesson`);
  elements.totalBarFill.style.width = `${totalPercent}%`;
  elements.totalBarFill.style.backgroundColor = colorForPercent(totalPercent);
  elements.totalBar.setAttribute("aria-valuenow", String(Math.round(totalPercent)));
  elements.totalBar.setAttribute(
    "aria-valuetext",
    `${formatSpoken(remainingMs)} remaining in the lesson`,
  );
  elements.totalElapsed.textContent = `${formatClock(elapsedMs, showHours)} elapsed`;
  elements.totalPercent.textContent = `${Math.round(totalPercent)}% remaining`;

  timers.forEach((timer, index) => {
    const view = stageViews[index];
    if (!view) return;

    const status = stageStatusFor(index);
    const percent = timer.durationMs ? (Math.max(0, timer.remainingMs) / timer.durationMs) * 100 : 0;
    const showStageHours = timer.durationMs >= 3600000;

    view.section.dataset.status = status;
    view.statusEl.textContent = STATUS_LABELS[status];
    view.clock.textContent = formatClock(timer.remainingMs, showStageHours);
    view.clock.setAttribute(
      "aria-label",
      `${formatSpoken(timer.remainingMs)} remaining in ${timer.title}`,
    );
    view.fill.style.width = `${percent}%`;
    view.fill.style.backgroundColor = colorForPercent(percent);
    view.railFill.style.width = `${percent}%`;
    view.railFill.style.backgroundColor = colorForPercent(percent);
    view.percent.textContent = `${Math.round(percent)}% remaining`;
    view.bar.setAttribute("aria-valuenow", String(Math.round(percent)));
    view.bar.setAttribute(
      "aria-valuetext",
      `${formatSpoken(timer.remainingMs)} remaining in ${timer.title}`,
    );
  });
}

function clearTimerInterval() {
  if (state.intervalId !== null) {
    window.clearInterval(state.intervalId);
    state.intervalId = null;
  }
}

function finishLesson() {
  state.status = "complete";
  state.currentIndex = timers.length;
  clearTimerInterval();
}

function advance(amountMs) {
  let remaining = amountMs;

  while (remaining > 0 && state.currentIndex < timers.length) {
    const timer = timers[state.currentIndex];

    if (timer.remainingMs > remaining) {
      timer.remainingMs -= remaining;
      remaining = 0;
    } else {
      remaining -= timer.remainingMs;
      timer.remainingMs = 0;
      state.currentIndex += 1;

      if (state.currentIndex >= timers.length) {
        finishLesson();
        return;
      }
    }
  }
}

function tick() {
  const now = performance.now();
  const delta = now - state.lastTick;
  state.lastTick = now;

  if (delta <= 0) return;

  advance(delta);
  render();
}

function beginRunning() {
  state.status = "running";
  state.lastTick = performance.now();

  if (state.intervalId === null) {
    state.intervalId = window.setInterval(tick, 100);
  }

  render();
}

function pauseLesson() {
  state.status = "paused";
  clearTimerInterval();
  render();
}

function toggleTimer() {
  if (state.status === "idle") {
    beginRunning();
    return;
  }

  if (state.status === "running") {
    pauseLesson();
    return;
  }

  if (state.status === "paused") {
    beginRunning();
  }
}

function resetLesson() {
  clearTimerInterval();
  timers.forEach((timer) => {
    timer.remainingMs = timer.durationMs;
  });
  state.currentIndex = 0;
  state.status = "idle";
  render();
}

function openResetDialog() {
  if (!elements.resetDialog) return;

  if (typeof elements.resetDialog.showModal === "function") {
    elements.resetDialog.showModal();
  } else if (window.confirm("Reset every timer and return to the first stage?")) {
    resetLesson();
  }
}

function showLoadError(error) {
  elements.stages.setAttribute("aria-busy", "false");
  const notice = document.createElement("div");
  notice.className = "notice";
  const title = document.createElement("h2");
  title.textContent = "The rundown did not load";
  const copy = document.createElement("p");
  copy.textContent =
    "Stage Cue could not read the lesson storage. Check that the local server is running and that lessons/ contains a valid lesson.";
  const hint = document.createElement("p");
  hint.textContent = "Start the local server with ";
  const code = document.createElement("code");
  code.textContent = "npm start";
  hint.append(code, document.createTextNode(" and reload, or create a lesson in the builder."));
  const detail = document.createElement("p");
  detail.textContent = `Details: ${error.message}`;

  notice.append(title, copy, hint, detail);
  elements.stages.replaceChildren(notice);
  elements.lessonStatusText.textContent = "Could not load";
  elements.currentStageName.textContent = "No rundown";
  elements.currentClock.textContent = "0:00";
  elements.currentBarFill.style.width = "0%";
  elements.currentPlanned.textContent = "Planned 0:00";
  elements.currentPercent.textContent = "0% remaining";
  elements.totalElapsed.textContent = "No rundown loaded";
  elements.startButton.disabled = true;
  elements.resetButton.disabled = true;
}

function showLoadingState() {
  elements.stages.setAttribute("aria-busy", "true");
  const loading = document.createElement("div");
  loading.className = "loading";
  const line = document.createElement("span");
  line.className = "loading__line";
  line.setAttribute("aria-hidden", "true");
  const copy = document.createElement("p");
  copy.textContent = "Loading the lesson rundown…";
  loading.append(line, copy);
  elements.stages.replaceChildren(loading);
  elements.startButton.disabled = true;
  elements.resetButton.disabled = true;
}

async function fetchLessonList() {
  const response = await fetch("/api/lessons", { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`The server returned ${response.status}.`);
  }

  const data = await response.json();
  return Array.isArray(data?.lessons) ? data.lessons : [];
}

function populateLessonSelect(lessons) {
  const fragment = document.createDocumentFragment();

  lessons.forEach((lesson) => {
    const option = document.createElement("option");
    option.value = lesson.id;
    option.textContent = lesson.title;
    fragment.append(option);
  });

  elements.lessonSelect.replaceChildren(fragment);
  elements.lessonSelect.disabled = false;
}

function rememberLesson(id) {
  currentLessonId = id;
  elements.lessonSelect.value = id;
  elements.editLessonLink.href = `editor.html?id=${encodeURIComponent(id)}`;

  try {
    window.localStorage.setItem(LAST_VIEWED_LESSON_KEY, id);
  } catch {
    // Selection still works when browser storage is unavailable.
  }
}

async function loadLessonById(id) {
  clearTimerInterval();
  state.status = "idle";
  state.currentIndex = 0;
  showLoadingState();

  try {
    const response = await fetch(`/api/lessons/${encodeURIComponent(id)}`, {
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`The server returned ${response.status}.`);
    }

    const data = await response.json();
    const source = data?.timers;

    if (!Array.isArray(source) || source.length === 0) {
      throw new Error("No stages were found in this lesson.");
    }

    const normalized = (await Promise.all(source.map(normalizeTimer))).filter(
      (timer) => timer.durationMs > 0,
    );

    if (normalized.length === 0) {
      throw new Error("No stage has a valid duration.");
    }

    timers = normalized.map((timer) => ({ ...timer, remainingMs: timer.durationMs }));
    totalDurationMs = timers.reduce((sum, timer) => sum + timer.durationMs, 0);

    const resolvedId = String(data.id || id);
    rememberLesson(resolvedId);

    const lessonName = String(data.title || data.lesson || resolvedId);
    document.title = `${lessonName} · Stage Cue`;
    const tagline = document.querySelector(".brand__tagline");
    if (tagline) tagline.textContent = lessonName;

    renderStages();
    elements.stages.setAttribute("aria-busy", "false");
    elements.startButton.disabled = false;
    elements.resetButton.disabled = false;
    render();
  } catch (error) {
    showLoadError(error);
  }
}

async function initLessons() {
  try {
    const lessons = await fetchLessonList();

    if (lessons.length === 0) {
      throw new Error("No lessons have been saved yet. Use Create new lesson to add one.");
    }

    populateLessonSelect(lessons);

    let selectedId = null;
    try {
      selectedId = window.localStorage.getItem(LAST_VIEWED_LESSON_KEY);
    } catch {
      selectedId = null;
    }

    if (!selectedId || !lessons.some((lesson) => lesson.id === selectedId)) {
      selectedId = lessons[0].id;
    }

    elements.lessonSelect.value = selectedId;
    await loadLessonById(selectedId);
  } catch (error) {
    showLoadError(error);
  }
}

elements.stages.addEventListener("click", (event) => {
  const head = event.target.closest(".stage__head");
  if (!head || !elements.stages.contains(head)) return;
  toggleStage(head.closest(".stage"));
});

elements.lessonSelect.addEventListener("change", async () => {
  const id = elements.lessonSelect.value;
  if (!id || id === currentLessonId) return;

  elements.lessonSelect.disabled = true;
  await loadLessonById(id);
  if (currentLessonId) {
    elements.lessonSelect.value = currentLessonId;
  }
  elements.lessonSelect.disabled = false;
});

elements.startButton.addEventListener("click", toggleTimer);
elements.resetButton.addEventListener("click", openResetDialog);

elements.resetDialog.addEventListener("close", () => {
  if (elements.resetDialog.returnValue === "confirm") {
    resetLesson();
  }
  elements.resetDialog.returnValue = "";
});

initLessons();
