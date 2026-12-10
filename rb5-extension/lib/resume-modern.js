// resume-modern.js — "Modern Blue", "Classic Serif", "Executive Banner",
// "Two Column" and "Plum Timeline"
// resume layouts (see THEMES), shared by BOTH PDF builders:
// the extension (lib/pdf.js, pdf-lib) and the web app (lib/rb5/pdf.cjs, pdfkit).
// It only measures and positions; each builder passes a small `surface`:
//   width, height
//   measure(text, font, size)                        font: regular | bold | italic
//   text(text, x, baselineY, { font, size, color })  y grows downwards
//   rule(x1, x2, y, thickness, color)
//   icon(svgPath, x, y, size, color)                 path drawn in a 24x24 box
//   link(x, y, width, height, url)
//   addPage()
//   clean(text)                                      drop unencodable characters
(function (global) {
  const INK = "#111111";
  // What differs between the styles; everything else is common. Each
  // builder picks the font family (Helvetica / Times) from the same id.
  const THEMES = {
    modern: {
      accent: "#365F86",
      band: null, // section headings: left-aligned over a rule
      orgFont: "italic",
      contactOrder: ["email", "phone", "location", "linkedin", "github"],
      contactColumns: 0, // flow on one line
      yearFirst: false,
      languageColumns: 3,
    },
    serif: {
      accent: INK,
      band: "#EDEDED", // section headings: centered on a shaded band
      orgFont: "regular",
      contactOrder: ["location", "email", "phone", "linkedin", "github"],
      contactColumns: 2,
      yearFirst: true, // "2024 Jul – Present"
      languageColumns: 2,
    },
    banner: {
      accent: "#045D85",
      band: "#EAF3F7",
      banner: true, // full-width colored header with white text
      sectionIcons: true, // icon + UPPERCASE title on the band
      orgBelow: true, // organisation on its own line under the title
      orgFont: "regular",
      orgColor: INK,
      dateColor: "#045D85",
      bullet: "-",
      contactOrder: ["email", "phone", "location", "linkedin", "github"],
      contactColumns: 0,
      yearFirst: false,
      listColumns: 3,
      languageColumns: 3,
      plainLanguages: true, // bold name over level, no bullets
    },
    columns: {
      accent: INK,
      columns: true, // sidebar + main column, see drawColumns
      sectionIcons: true,
      band: null,
      orgBelow: true,
      orgFont: "regular",
      stacked: true, // "dates | location" under the organisation
      numericDates: true, // "01/2021 – Present"
      contactOrder: ["location", "phone", "email", "linkedin", "github"],
      contactColumns: 1,
      listColumns: 1,
      skillGroupColumns: 1,
      languageColumns: 1,
      languageDots: true,
    },
    plum: {
      accent: INK,
      topBar: "#6B3A5B", // strip across the page top; also the icon color
      uppercase: true,
      summaryHeading: false,
      datesLeft: true, // dates / location in a column left of each entry
      band: null,
      numericDates: true,
      contactOrder: ["email", "phone", "location", "linkedin", "github"],
      contactColumns: 0,
      certDateBelow: true,
      listColumns: 3,
      languageColumns: 3,
    },
  };
  const WHITE = "#FFFFFF";
  const MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const ROUNDED =
    "M5 0H19A5 5 0 0 1 24 5V19A5 5 0 0 1 19 24H5A5 5 0 0 1 0 19V5A5 5 0 0 1 5 0z";
  const CIRCLE = "M12 0A12 12 0 1 0 12 24A12 12 0 1 0 12 0z";

  // Holes wind opposite to the outline so a non-zero fill leaves them open.
  const SECTION_ICONS = {
    Summary:
      "M2 4H22V20H2zM8 8a2 2 0 1 0 0 4a2 2 0 1 0 0 -4zM4.5 16.5H11.5C11.5 14.2 10 13.3 8 13.3C6 13.3 4.5 14.2 4.5 16.5zM14 9V10.5H20V9zM14 13V14.5H20V13z",
    "Professional Experience":
      "M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z",
    Education:
      "M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3L1 9l11 6 9-4.91V17h2V9L12 3z",
    Projects:
      "M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z",
    Skills:
      "M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z",
    Languages:
      "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z",
    Certificates:
      "M12 2a6 6 0 1 1 0 12a6 6 0 1 1 0 -12zM8 14.8V22l4-2.5l4 2.5V14.8c-2.4 1.6-5.6 1.6-8 0z",
  };
  const MARGIN_X = 44;
  const MARGIN_Y = 42;
  const BODY = 9.5;
  const LINE = 12.5;
  const SIDE_W = 130; // right-hand dates / location column
  const MAX_SKILL_BULLETS = 16;

  const ICONS = {
    email:
      "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z",
    phone:
      "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z",
    location:
      "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
    linkedin:
      "M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0 -3.26 -3.26c-.85 0-1.84.52-2.32 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.79M6.88 8.56a1.68 1.68 0 0 0 1.68 -1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0 -1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z",
    github:
      "M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33s1.71.11 2.5.33c1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z",
  };

  /** helpers: { fmtSpan(start, end), certLabel(cert) } from the calling builder. */
  function renderModernResume(surface, resume = {}, helpers, themeId = "modern") {
    const theme = THEMES[themeId] || THEMES.modern;
    const ACCENT = theme.accent;
    const span = (start, end) => {
      const s = helpers.fmtSpan(start, end);
      if (theme.numericDates) {
        return s.replace(/([A-Z][a-z]{2}) (\d{4})/g, (all, mon, year) => {
          const n = MONTHS.indexOf(mon) + 1;
          return n ? `${String(n).padStart(2, "0")}/${year}` : all;
        });
      }
      return theme.yearFirst ? s.replace(/([A-Z][a-z]{2}) (\d{4})/g, "$2 $1") : s;
    };
    // Re-pointed per column by drawColumns.
    let left = MARGIN_X;
    let right = surface.width - MARGIN_X;
    let width = right - left;
    const bottom = surface.height - MARGIN_Y;
    const str = (v) => surface.clean(String(v ?? "")).trim();
    let y = MARGIN_Y; // top of the next line

    function ensure(needed) {
      if (y + needed <= bottom) return;
      surface.addPage();
      y = MARGIN_Y;
    }

    // runs: [{ text, font, color }] -> lines of positioned words.
    function wrap(runs, maxWidth, size = BODY) {
      const lines = [[]];
      let x = 0;
      let gap = 0;
      for (const run of runs) {
        const font = run.font || "regular";
        const space = surface.measure(" ", font, size);
        const clean = surface.clean(String(run.text ?? ""));
        for (const token of clean.split(/(\s+)/)) {
          if (!token) continue;
          if (/^\s+$/.test(token)) {
            gap = space;
            continue;
          }
          let rest = token;
          while (rest) {
            let w = surface.measure(rest, font, size);
            let line = lines[lines.length - 1];
            if (line.length && x + gap + w > maxWidth) {
              lines.push((line = []));
              x = 0;
            }
            if (!line.length) gap = 0;
            let part = rest;
            while (part.length > 1 && w > maxWidth) {
              part = part.slice(0, -1);
              w = surface.measure(part, font, size);
            }
            line.push({ text: part, x: x + gap, font, color: run.color || INK });
            x += gap + w;
            gap = 0;
            rest = rest.slice(part.length);
          }
        }
      }
      return lines.filter((l) => l.length);
    }

    function drawLine(words, x, top, size = BODY) {
      // Adjacent words in one style are emitted as a single string so the
      // PDF's text layer (what an ATS reads) keeps its spaces.
      let i = 0;
      while (i < words.length) {
        const first = words[i];
        let text = first.text;
        let j = i + 1;
        while (
          j < words.length &&
          words[j].font === first.font &&
          words[j].color === first.color
        ) {
          text += ` ${words[j].text}`;
          j += 1;
        }
        surface.text(text, x + first.x, top + size, {
          font: first.font,
          size,
          color: first.color,
        });
        i = j;
      }
    }

    function paragraph(runs, { size = BODY, line = LINE } = {}) {
      for (const words of wrap(runs, width, size)) {
        ensure(line);
        drawLine(words, left, y, size);
        y += line;
      }
    }

    function bulletDot(x, top) {
      surface.text(theme.bullet || "•", x, top + BODY, { font: "regular", size: BODY, color: INK });
    }

    function bullet(text, w) {
      wrap([{ text }], w - 9).forEach((words, i) => {
        ensure(LINE);
        if (i === 0) bulletDot(left, y);
        drawLine(words, left + 9, y);
        y += LINE;
      });
    }

    // `keep`: height of the first content that must stay with the heading.
    function section(title, keep = LINE * 2) {
      y += 9;
      ensure(24 + keep);
      if (theme.band) {
        surface.rule(left, right, y + 9, 18, theme.band);
        const icon = theme.sectionIcons ? SECTION_ICONS[title] : null;
        const label = theme.sectionIcons ? title.toUpperCase() : title;
        const size = theme.sectionIcons ? 11 : 12;
        const iconW = icon ? 18 : 0;
        const w = iconW + surface.measure(label, "bold", size);
        const x = (left + right - w) / 2;
        if (icon) surface.icon(icon, x, y + 2.5, 13, ACCENT);
        surface.text(label, x + iconW, y + 13, {
          font: "bold",
          size,
          color: ACCENT,
        });
        y += 25;
        return;
      }
      const icon = theme.sectionIcons ? SECTION_ICONS[title] : null;
      if (icon) surface.icon(icon, left, y + 1, 13.5, ACCENT);
      const label = theme.uppercase ? title.toUpperCase() : title;
      surface.text(label, left + (icon ? 20 : 0), y + 12, {
        font: "bold",
        size: 12,
        color: ACCENT,
      });
      y += 17;
      surface.rule(left, right, y, theme.columns ? 0.7 : 1.2, ACCENT);
      y += 7;
    }

    /** Dates and location in a left column; organisation over title beside it. */
    function datedEntry({ title, org, side, bullets }) {
      const sideW = 118;
      const pageLeft = left;
      const sideLines = side
        .filter(Boolean)
        .flatMap((s) => wrap([{ text: s }], sideW - 10));
      const mainW = width - sideW;
      const head = [
        ...wrap([{ text: org, font: "bold" }], mainW),
        ...wrap([{ text: title, font: org ? "italic" : "bold" }], mainW),
      ];
      ensure(
        Math.max(head.length + (bullets.length ? 1 : 0), sideLines.length) * LINE,
      );
      const top = y;
      sideLines.forEach((words, i) => drawLine(words, pageLeft, top + i * LINE));
      left = pageLeft + sideW; // bullets hang off `left`
      for (const words of head) {
        drawLine(words, left, y);
        y += LINE;
      }
      for (const b of bullets) bullet(b, mainW);
      left = pageLeft;
      // Smaller y means the bullets ran onto a new page.
      if (y >= top) y = Math.max(y, top + sideLines.length * LINE);
      y += 6;
    }

    /**
     * Title + organisation on the left, `side` lines right-aligned beside them
     * (or, in a stacked theme, joined on a line underneath).
     */
    function entry({ title, org, side, bullets = [] }) {
      if (theme.datesLeft) {
        datedEntry({ title, org, side, bullets });
        return;
      }
      const mainW = theme.stacked ? width : width - SIDE_W - 12;
      const runs = [];
      if (title) runs.push({ text: org && !theme.orgBelow ? `${title}, ` : title, font: "bold" });
      const orgRun = { text: org, font: theme.orgFont, color: theme.orgColor || ACCENT };
      if (org && !theme.orgBelow) runs.push(orgRun);
      const head = wrap(runs, mainW);
      if (org && theme.orgBelow) head.push(...wrap([orgRun], mainW));
      if (theme.stacked) {
        const meta = side.filter(Boolean).join(" | ");
        if (meta) head.push(...wrap([{ text: meta }], mainW));
      }
      const sideLines = (theme.stacked ? [] : side)
        .map((s, i) => ({ text: s, color: i === 0 ? theme.dateColor : undefined }))
        .filter((run) => run.text)
        .flatMap((run) => wrap([run], SIDE_W));
      ensure(
        Math.max(head.length + (bullets.length ? 1 : 0), sideLines.length) * LINE,
      );
      sideLines.forEach((words, i) => {
        const text = words.map((w) => w.text).join(" ");
        const w = surface.measure(text, "regular", BODY);
        surface.text(text, right - w, y + i * LINE + BODY, {
          font: "regular",
          size: BODY,
          color: words[0].color,
        });
      });
      const sideBottom = y + sideLines.length * LINE;
      const top = y;
      for (const words of head) {
        drawLine(words, left, y);
        y += LINE;
      }
      for (const b of bullets) bullet(b, mainW);
      // Smaller y means the bullets ran onto a new page.
      if (y >= top) y = Math.max(y, sideBottom);
      y += 6;
    }

    /** Cells (each a list of runs-per-line) laid out row by row in N columns. */
    function grid(cells, columns, dots = true) {
      const colW = width / columns;
      const indent = dots ? 9 : 0;
      for (let i = 0; i < cells.length; i += columns) {
        const row = cells
          .slice(i, i + columns)
          .map((lines) => lines.flatMap((runs) => wrap(runs, colW - indent - 12)));
        const height = Math.max(...row.map((l) => l.length)) * LINE;
        ensure(height);
        row.forEach((lines, c) => {
          const x = left + c * colW;
          if (dots) bulletDot(x, y);
          lines.forEach((words, n) => drawLine(words, x + indent, y + n * LINE));
        });
        y += height + 4;
      }
    }

    // ---- header ----
    const contact = resume.contact || {};
    const href = (v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`);
    const pretty = (v) =>
      v.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
    const items = theme.contactOrder
      .map((kind) => ({ kind, value: str(contact[kind]) }))
      .filter((i) => i.value);

    function drawBanner() {
      const name = str(contact.full_name) || "Resume";
      const headline = str(resume.headline_role);
      const nameLines = wrap([{ text: name, font: "bold", color: WHITE }], width, 24);
      const headX = left + surface.measure(name, "bold", 24) + 12;
      const inline =
        nameLines.length === 1 &&
        headX + surface.measure(headline, "regular", 15) <= right;
      const headLines =
        headline && !inline ? wrap([{ text: headline, color: WHITE }], width, 15) : [];

      let x = left;
      let row = 0;
      const placed = items.map(({ kind, value }) => {
        const isUrl = kind === "linkedin" || kind === "github";
        const text = isUrl ? pretty(value) : value;
        const w = 18 + surface.measure(text, "regular", 9);
        if (x > left && x + w > right) {
          x = left;
          row += 1;
        }
        const at = { kind, text, x, row, w, url: isUrl ? href(value) : "" };
        x += w + 14;
        return at;
      });
      const rows = items.length ? row + 1 : 0;
      // Height first: the background has to be painted under the text.
      const height =
        28 + nameLines.length * 30 + headLines.length * 19 + 6 + rows * 19 + 18;
      surface.rule(0, surface.width, height / 2, height, ACCENT);

      y = 28;
      for (const words of nameLines) {
        drawLine(words, left, y, 24);
        y += 30;
      }
      if (headline && inline) {
        surface.text(headline, headX, y - 6, { font: "regular", size: 15, color: WHITE });
      }
      for (const words of headLines) {
        drawLine(words, left, y, 15);
        y += 19;
      }
      y += 6;
      for (const c of placed) {
        const top = y + c.row * 19;
        surface.icon(CIRCLE, c.x, top, 14, WHITE);
        surface.icon(ICONS[c.kind], c.x + 2.75, top + 2.75, 8.5, ACCENT);
        surface.text(c.text, c.x + 18, top + 10.2, { font: "regular", size: 9, color: WHITE });
        if (c.url) surface.link(c.x, top, c.w, 14, c.url);
      }
      y = height + 3;
    }

    /** Centered name + italic headline, then centered contact rows. */
    function drawCenteredHeader() {
      const mid = (left + right) / 2;
      surface.rule(0, surface.width, 8, 16, theme.topBar);
      y = 34;
      const centered = (words, size, line) => {
        const last = words[words.length - 1];
        const w = last.x + surface.measure(last.text, last.font, size);
        drawLine(words, mid - w / 2, y, size);
        y += line;
      };
      const name = str(contact.full_name) || "Resume";
      const headline = str(resume.headline_role);
      const nameW = surface.measure(name, "bold", 24);
      const headW = surface.measure(headline, "italic", 18);
      if (headline && nameW + 12 + headW <= width) {
        const x = mid - (nameW + 12 + headW) / 2;
        surface.text(name, x, y + 24, { font: "bold", size: 24, color: INK });
        surface.text(headline, x + nameW + 12, y + 24, {
          font: "italic",
          size: 18,
          color: INK,
        });
        y += 30;
      } else {
        for (const l of wrap([{ text: name, font: "bold" }], width, 24)) centered(l, 24, 30);
        for (const l of wrap([{ text: headline, font: "italic" }], width, 18)) centered(l, 18, 23);
      }
      y += 8;

      const rows = [];
      for (const { kind, value } of items) {
        const isUrl = kind === "linkedin" || kind === "github";
        const text = isUrl ? pretty(value) : value;
        const w = 18 + surface.measure(text, "regular", 9);
        let row = rows[rows.length - 1];
        if (!row || row.w + 12 + w > width) {
          rows.push((row = { w: -12, cells: [] }));
        }
        row.cells.push({ kind, text, w, url: isUrl ? href(value) : "" });
        row.w += 12 + w;
      }
      for (const row of rows) {
        let x = mid - row.w / 2;
        for (const c of row.cells) {
          // Outlined box: the bar color with a white one inset in it.
          surface.icon(ROUNDED, x, y, 13, theme.topBar);
          surface.icon(ROUNDED, x + 0.7, y + 0.7, 11.6, WHITE);
          surface.icon(ICONS[c.kind], x + 2.75, y + 2.75, 7.5, theme.topBar);
          surface.text(c.text, x + 18, y + 9.8, { font: "regular", size: 9, color: INK });
          if (c.url) surface.link(x, y, c.w, 13, c.url);
          x += c.w + 12;
        }
        y += 18;
      }
    }

    function drawHeader() {
      paragraph(
        [{ text: str(contact.full_name) || "Resume", font: "bold", color: ACCENT }],
        { size: 22, line: 26 },
      );
      if (str(resume.headline_role)) {
        paragraph([{ text: str(resume.headline_role) }], { size: 13, line: 17 });
      }
      y += 6;

      let cx = left;
      items.forEach(({ kind, value }, i) => {
        const isUrl = kind === "linkedin" || kind === "github";
        let text = isUrl ? pretty(value) : value;
        let w = surface.measure(text, "regular", 9);
        if (theme.contactColumns) {
          const colW = width / theme.contactColumns;
          const column = i % theme.contactColumns;
          cx = left + column * colW;
          if (i && column === 0) y += 17;
          // Shorten rather than run into the next column; links keep their URL.
          while (text.length > 4 && w > colW - 24) {
            text = `${text.replace(/\.\.\.$/, "").slice(0, -1)}...`;
            w = surface.measure(text, "regular", 9);
          }
        } else if (cx > left && cx + 14 + w > right) {
          cx = left;
          y += 15;
        }
        surface.icon(ICONS[kind], cx, y, 10.5, ACCENT);
        surface.text(text, cx + 14, y + 8.5, { font: "regular", size: 9, color: INK });
        if (isUrl) surface.link(cx, y - 1, 14 + w, 13, href(value));
        cx += 14 + w + 14;
      });
      if (items.length) y += 15;
    }

    // ---- sections ----
    function educationDates(e) {
      const dates = str(e.years) || span(e.start, e.end);
      // Sidebar style shows years only for education.
      return theme.numericDates ? dates.replace(/\b\d{2}\/(\d{4})/g, "$1") : dates;
    }

    function drawSummary() {
      if (str(resume.summary)) {
        if (theme.summaryHeading === false) y += 8;
        else section("Summary");
        paragraph([{ text: resume.summary }]);
      }
    }

    function drawExperience() {
      const experience = resume.experience || [];
      if (experience.length) {
        section("Professional Experience", LINE * 3);
        for (const e of experience) {
          entry({
            title: str(e.role),
            org: str(e.company),
            side: [span(e.start, e.end), str(e.location)],
            bullets: (e.bullets || []).filter((b) => str(b)),
          });
        }
      }
    }

    function drawEducation() {
      const education = resume.education || [];
      if (education.length) {
        section("Education");
        for (const e of education) {
          entry({
            title: str(e.degree),
            org: str(e.school),
            side: [educationDates(e), str(e.location)],
          });
        }
      }
    }

    function drawSkills() {
      const groups = (resume.skill_groups || []).filter((g) => (g.skills || []).length);
      const skills = groups.flatMap((g) => g.skills);
      if (skills.length) {
        section("Skills");
        // A short list gets one bullet per skill. Generated resumes carry 65-75
        // skills, which would fill a page that way, so those go by category.
        grid(
          skills.length <= MAX_SKILL_BULLETS
            ? skills.map((s) => [[{ text: s }]])
            : groups.map((g) => [
                [
                  ...(str(g.category) ? [{ text: `${str(g.category)}: `, font: "bold" }] : []),
                  { text: g.skills.join(", ") },
                ],
              ]),
          (skills.length <= MAX_SKILL_BULLETS
            ? theme.listColumns
            : theme.skillGroupColumns) || 2,
        );
      }
    }

    function drawLanguages() {
      // Not produced by the generator today; drawn only when a resume has it.
      const languages = (resume.languages || [])
        .map((l) => (typeof l === "string" ? { name: l } : l || {}))
        .filter((l) => str(l.name));
      if (languages.length) {
        section("Languages");
        if (theme.languageDots) {
          languages.forEach(drawLanguageDots);
          return;
        }
        grid(
          languages.map((l) => [
            [{ text: str(l.name), font: theme.band && !theme.plainLanguages ? "regular" : "bold" }],
            ...(str(l.level) ? [[{ text: str(l.level) }]] : []),
          ]),
          theme.languageColumns,
          !!theme.band && !theme.plainLanguages,
        );
      }
    }

    function drawCertificates() {
      const certs = (resume.certifications || []).map(helpers.certLabel).filter(Boolean);
      if (certs.length) {
        section("Certificates");
        if (theme.certDateBelow) {
          const cells = (resume.certifications || [])
            .map((c) => (typeof c === "string" ? { name: c } : c || {}))
            .filter((c) => str(c.name))
            .map((c) => [
              [{ text: str(c.name), font: "bold" }],
              ...(str(c.date) ? [[{ text: str(c.date) }]] : []),
            ]);
          grid(cells, theme.listColumns, false);
          return;
        }
        grid(certs.map((c) => [[{ text: c }]]), theme.listColumns || 2);
      }
    }

    // "French  ●●●●○" — five dots, filled according to the level.
    function drawLanguageDots(l) {
      const level = str(l.level).toLowerCase();
      const filled = /native|bilingual|mother/.test(level)
        ? 5
        : /fluent|proficient|advanced|c[12]/.test(level)
          ? 4
          : /conversational|intermediate|b[12]/.test(level)
            ? 3
            : /basic|beginner|elementary|a[12]/.test(level)
              ? 2
              : 0; // unknown wording: print it instead of guessing
      ensure(LINE + 4);
      drawLine(wrap([{ text: str(l.name) }], width - 70)[0] || [], left, y);
      if (filled) {
        for (let i = 0; i < 5; i += 1) {
          const x = right - 5 - (4 - i) * 11;
          surface.icon(CIRCLE, x, y + 3.5, 5, i < filled ? INK : "#D9D9D9");
        }
      } else if (level) {
        const w = surface.measure(str(l.level), "regular", BODY);
        surface.text(str(l.level), right - w, y + BODY, {
          font: "regular",
          size: BODY,
          color: INK,
        });
      }
      y += LINE + 4;
    }

    // Not produced by the generator today; drawn only when a resume has it.
    function drawProjects() {
      const projects = resume.projects || [];
      if (!projects.length) return;
      section("Projects", LINE * 3);
      for (const p of projects) {
        entry({
          title: str(p.name),
          org: [str(p.company), str(p.location)].filter(Boolean).join(", "),
          side: [span(p.start, p.end)],
          bullets: (p.bullets || []).filter((b) => str(b)),
        });
      }
    }

    function drawColumns() {
      const sheet = surface;
      // Each column paginates on its own, so record the drawing per page and
      // replay it page by page at the end.
      const pages = [[]];
      let current = 0;
      const record =
        (op) =>
        (...args) =>
          pages[current].push(() => sheet[op](...args));
      surface = {
        width: sheet.width,
        height: sheet.height,
        clean: sheet.clean,
        measure: sheet.measure,
        text: record("text"),
        rule: record("rule"),
        icon: record("icon"),
        link: record("link"),
        addPage: () => {
          current += 1;
          if (!pages[current]) pages[current] = [];
        },
      };
      const startColumn = (x1, x2, top) => {
        current = 0;
        left = x1;
        right = x2;
        width = x2 - x1;
        y = top;
      };

      startColumn(32, 212, MARGIN_Y - 8);
      drawHeader();
      drawSummary();
      drawEducation();
      drawLanguages();
      drawSkills();

      startColumn(234, sheet.width - 32, MARGIN_Y - 13);
      drawExperience();
      drawProjects();
      drawCertificates();

      pages.forEach((ops, i) => {
        if (i) sheet.addPage();
        ops.forEach((op) => op());
      });
    }

    if (theme.columns) {
      drawColumns();
    } else if (theme.topBar) {
      drawCenteredHeader();
      drawSummary();
      drawExperience();
      drawProjects();
      drawEducation();
      drawCertificates();
      drawSkills();
      drawLanguages();
    } else {
      if (theme.banner) drawBanner();
      else drawHeader();
      drawSummary();
      drawExperience();
      drawProjects();
      drawEducation();
      drawSkills();
      drawLanguages();
      drawCertificates();
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { renderModernResume };
  } else {
    global.BananaResumeModern = { renderModernResume };
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
