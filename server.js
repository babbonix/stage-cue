const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname);
const port = Number(process.env.PORT) || 4173;
const lessonsDir = path.join(root, "lessons");

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeTitle(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function slugify(value) {
  return (
    normalizeTitle(value)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "lesson"
  );
}

function isValidLessonId(id) {
  return typeof id === "string" && /^[a-z0-9][a-z0-9-]*$/.test(id);
}

function readJsonBody(request, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let body = "";
    let settled = false;

    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      if (settled) return;
      body += chunk;
      if (body.length > limit) {
        settled = true;
        reject(httpError("Request body is too large.", 413));
      }
    });
    request.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(body);
    });
    request.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

async function ensureLessonsDir() {
  await fs.promises.mkdir(lessonsDir, { recursive: true });
}

async function readLessonRecord(id) {
  const filePath = path.join(lessonsDir, id, "lesson.json");
  const raw = await fs.promises.readFile(filePath, "utf8");
  const data = JSON.parse(raw);
  const title = normalizeTitle(data?.title ?? data?.lesson) || id;
  const timers = Array.isArray(data?.timers) ? data.timers : [];

  return {
    id,
    title,
    unit: String(data?.unit || "seconds"),
    timers,
    updatedAt: data?.updatedAt || null,
  };
}

async function readLessonSummaries() {
  await ensureLessonsDir();
  const entries = await fs.promises.readdir(lessonsDir, { withFileTypes: true });
  const summaries = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidLessonId(entry.name)) continue;
    try {
      const record = await readLessonRecord(entry.name);
      const totalSeconds = record.timers.reduce((sum, timer) => {
        const durationSeconds = Number(timer?.durationSeconds);
        return sum + (Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0);
      }, 0);

      summaries.push({
        id: record.id,
        title: record.title,
        stageCount: record.timers.length,
        totalSeconds: Math.round(totalSeconds),
        updatedAt: record.updatedAt,
      });
    } catch {
      // Ignore directories that do not contain a valid lesson.
    }
  }

  summaries.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
  return summaries;
}

async function readLessonDetail(id) {
  const record = await readLessonRecord(id);
  const lessonDirectory = path.join(lessonsDir, id);

  const timers = await Promise.all(
    record.timers.map(async (timer, index) => {
      const rawDescription = String(timer?.description ?? `${index + 1}.txt`);
      const fileName = path.basename(rawDescription) || `${index + 1}.txt`;
      let notes = "";

      try {
        notes = await fs.promises.readFile(path.join(lessonDirectory, fileName), "utf8");
      } catch {
        notes = "";
      }

      const rawSeconds =
        timer?.durationSeconds ??
        timer?.duration ??
        timer?.seconds ??
        (timer?.minutes != null ? Number(timer.minutes) * 60 : 0);
      const durationSeconds = Number(rawSeconds);

      return {
        title: String(timer?.title || `Stage ${index + 1}`),
        description: `lessons/${id}/${fileName}`,
        notes,
        durationSeconds: Number.isFinite(durationSeconds) ? Math.round(durationSeconds) : 0,
      };
    }),
  );

  return {
    id: record.id,
    title: record.title,
    lesson: record.title,
    unit: record.unit,
    timers,
  };
}

async function handleListLessons(response) {
  try {
    const lessons = await readLessonSummaries();
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ lessons }));
  } catch (error) {
    response.writeHead(error.statusCode || 500, {
      "Content-Type": "application/json; charset=utf-8",
    });
    response.end(JSON.stringify({ ok: false, error: error.message }));
  }
}

async function handleGetLesson(response, id) {
  if (!isValidLessonId(id)) {
    response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ ok: false, error: "Lesson not found." }));
    return;
  }

  try {
    const lesson = await readLessonDetail(id);
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(lesson));
  } catch (error) {
    const statusCode = error.code === "ENOENT" ? 404 : error.statusCode || 500;
    response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        ok: false,
        error: statusCode === 404 ? "Lesson not found." : error.message,
      }),
    );
  }
}

async function handleSaveLesson(request, response, requestedId) {
  try {
    const body = await readJsonBody(request);
    const payload = JSON.parse(body);
    const title = normalizeTitle(payload?.title ?? payload?.lesson);

    if (!title) {
      throw httpError("Enter a title for the lesson before saving.", 400);
    }

    const source = Array.isArray(payload) ? payload : payload?.timers;

    if (!Array.isArray(source) || source.length === 0) {
      throw httpError("Add at least one stage before saving.", 400);
    }

    const timers = source.map((item, index) => {
      const stageTitle = String(item?.title ?? "").trim();
      if (!stageTitle) {
        throw httpError(`Stage ${index + 1} needs a name.`, 400);
      }

      const durationSeconds = Number(item?.durationSeconds);
      if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
        throw httpError(`Stage ${index + 1} has an invalid duration.`, 400);
      }

      return {
        title: stageTitle,
        notes: typeof item?.description === "string" ? item.description : "",
        durationSeconds: Math.round(durationSeconds),
      };
    });

    const existing = await readLessonSummaries();
    const normalizedTitle = title.toLocaleLowerCase();
    let id =
      requestedId ||
      (typeof payload?.id === "string" && payload.id.trim() ? payload.id.trim() : "");

    if (id) {
      if (!isValidLessonId(id)) {
        throw httpError("Invalid lesson identifier.", 400);
      }

      if (!existing.some((lesson) => lesson.id === id)) {
        throw httpError("Lesson not found.", 404);
      }

      if (
        existing.some(
          (lesson) => lesson.id !== id && lesson.title.toLocaleLowerCase() === normalizedTitle,
        )
      ) {
        throw httpError("A lesson with this title already exists.", 409);
      }

      const desiredId = slugify(title);
      if (desiredId !== id && !existing.some((lesson) => lesson.id === desiredId)) {
        await fs.promises.rename(path.join(lessonsDir, id), path.join(lessonsDir, desiredId));
        id = desiredId;
      }
    } else {
      if (existing.some((lesson) => lesson.title.toLocaleLowerCase() === normalizedTitle)) {
        throw httpError("A lesson with this title already exists.", 409);
      }

      const baseId = slugify(title);
      let candidate = baseId;
      let suffix = 2;
      while (
        existing.some((lesson) => lesson.id === candidate) ||
        fs.existsSync(path.join(lessonsDir, candidate))
      ) {
        candidate = `${baseId}-${suffix}`;
        suffix += 1;
      }
      id = candidate;
    }

    const lessonDirectory = path.join(lessonsDir, id);
    await fs.promises.mkdir(lessonDirectory, { recursive: true });

    const noteFiles = new Set(timers.map((_, index) => `${index + 1}.txt`));
    const currentFiles = await fs.promises.readdir(lessonDirectory).catch(() => []);
    await Promise.all(
      currentFiles
        .filter((fileName) => fileName.endsWith(".txt") && !noteFiles.has(fileName))
        .map((fileName) =>
          fs.promises.unlink(path.join(lessonDirectory, fileName)).catch(() => {}),
        ),
    );

    await Promise.all(
      timers.map((timer, index) =>
        fs.promises.writeFile(
          path.join(lessonDirectory, `${index + 1}.txt`),
          timer.notes,
          "utf8",
        ),
      ),
    );

    const lessonData = {
      title,
      unit: "seconds",
      timers: timers.map((timer, index) => ({
        title: timer.title,
        description: `${index + 1}.txt`,
        durationSeconds: timer.durationSeconds,
      })),
      updatedAt: new Date().toISOString(),
    };

    await fs.promises.writeFile(
      path.join(lessonDirectory, "lesson.json"),
      `${JSON.stringify(lessonData, null, 2)}\n`,
      "utf8",
    );

    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ ok: true, lesson: { id, title } }));
  } catch (error) {
    const statusCode = error instanceof SyntaxError ? 400 : error.statusCode || 500;
    response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        ok: false,
        error: error instanceof SyntaxError ? "The lesson data is not valid JSON." : error.message,
      }),
    );
  }
}

const server = http.createServer((request, response) => {
  let pathname;

  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Bad request");
    return;
  }

  if (pathname === "/api/lessons") {
    if (request.method === "GET") {
      handleListLessons(response);
      return;
    }
    if (request.method === "POST") {
      handleSaveLesson(request, response, null);
      return;
    }
  }

  const lessonRoute = pathname.match(/^\/api\/lessons\/([^/]+)$/);
  if (lessonRoute) {
    const id = lessonRoute[1];
    if (request.method === "GET") {
      handleGetLesson(response, id);
      return;
    }
    if (request.method === "POST" || request.method === "PUT") {
      handleSaveLesson(request, response, id);
      return;
    }
  }

  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.resolve(root, `.${requestedPath}`);

  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Forbidden");
    return;
  }

  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }

    response.writeHead(200, {
      "Content-Type":
        contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    fs.createReadStream(filePath).pipe(response);
  });
});

server.listen(port, () => {
  console.log(`Stage Cue is running at http://localhost:${port}`);
});
