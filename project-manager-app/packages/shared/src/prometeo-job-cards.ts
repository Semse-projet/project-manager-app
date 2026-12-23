/**
 * Tarjetas de obra para una respuesta de Prometeo.
 * Solo entran presupuestos, cronogramas, evidencias pendientes o listas de trabajos
 * cuando la respuesta trae datos estructurados o una tabla/sección reconocible.
 * Una respuesta corriente se queda en texto o tabla. No se inventan cifras ni ids.
 */
import { parsePrometeoHtml, safePrometeoHref, shouldRenderPrometeoHtml, type PrometeoHtmlNode } from "./prometeo-html.js";
import { canonicalPrometeoMessage, decoratePrometeoReply } from "./prometeo-message.js";

export type PrometeoJobCardLocale = "es" | "en";
export type PrometeoJobCardKind = "budget" | "schedule" | "evidence" | "jobs";

export type PrometeoKnownJob = { id: string; title: string; status?: string };

export type PrometeoJobCardFact = { label: string; value: string };

export type PrometeoJobCardMutationKind = "approve_milestone" | "send_client_message" | "propose_release" | "save_drawing_budget";

export type PrometeoJobCardAction =
  | { id: string; kind: "open_job"; label: string; href: string; requiresConfirmation: false }
  | { id: string; kind: "export_pdf"; label: string; requiresConfirmation: false }
  | { id: string; kind: "share_whatsapp"; label: string; text: string; requiresConfirmation: false }
  | {
      id: string;
      kind: PrometeoJobCardMutationKind;
      label: string;
      requiresConfirmation: true;
      confirmText: string;
      registryNamespace: "milestones" | "communications" | "payments" | "jobs";
      registryTool: "approve" | "send_client_message" | "propose_release" | "save_drawing_budget";
      input: {
        milestoneId?: string;
        body?: string;
        projectId?: string;
        jobId?: string;
        materials?: number;
        labor?: number;
        total?: number;
        source?: string;
      };
    };

export type PrometeoJobCard = {
  id: string;
  kind: PrometeoJobCardKind;
  title: string;
  jobId: string | null;
  facts: PrometeoJobCardFact[];
  actions: PrometeoJobCardAction[];
};

export type PrometeoJobCardInput = {
  reply: string;
  locale?: PrometeoJobCardLocale;
  knownJobs?: PrometeoKnownJob[];
  blocks?: ReadonlyArray<{ type?: string; title?: string; payload?: unknown }>;
  executionResults?: ReadonlyArray<{ id?: string; namespace?: string; tool?: string; status?: string; output?: unknown }>;
  proposedActions?: ReadonlyArray<{ id?: string; namespace?: string; tool?: string; label?: string; requiresApproval?: boolean; input?: unknown }>;
};

const MAX_CARDS = 8;
const MAX_FACTS = 12;
const SAFE_JOB_ID = /^[A-Za-z0-9_-]{2,80}$/;
const MILESTONE_ID = /^(?=.*\d)[A-Za-z0-9_.:-]{4,64}$/;
const JOB_PATH = /\/(?:client\/jobs|worker\/jobs|jobs)\/[A-Za-z0-9_-]+/g;

const COPY = {
  es: {
    open: "Abrir trabajo",
    pdf: "Exportar PDF",
    share: "Compartir por WhatsApp",
    approve: "Aprobar hito",
    send: "Enviar mensaje",
    release: "Proponer liberación",
    save: "Guardar presupuesto",
    status: "Estado",
    schedule: "Cronograma de hitos",
    budget: "Presupuesto base",
    evidence: "Evidencias pendientes",
    jobs: "Trabajos",
    confirmApprove: "¿Confirmas aprobar este hito? No se libera dinero.",
    confirmSend: "¿Confirmas enviar este mensaje al cliente?",
    confirmRelease: "¿Confirmas proponer la liberación? No se mueve dinero hasta que un admin lo apruebe.",
    confirmSave: "¿Guardar este presupuesto base en el trabajo? No se guarda hasta que confirmes.",
    verify: "[VERIFICAR CON CLIENTE]",
  },
  en: {
    open: "Open job",
    pdf: "Export PDF",
    share: "Share on WhatsApp",
    approve: "Approve milestone",
    send: "Send message",
    release: "Propose release",
    save: "Save budget",
    status: "Status",
    schedule: "Milestone schedule",
    budget: "Base budget",
    evidence: "Pending evidence",
    jobs: "Jobs",
    confirmApprove: "Confirm approving this milestone? No money is released.",
    confirmSend: "Confirm sending this message to the client?",
    confirmRelease: "Confirm proposing the release? No money moves until an admin approves it.",
    confirmSave: "Save this base budget on the job? It is not saved until you confirm.",
    verify: "[VERIFY WITH CLIENT]",
  },
} as const;

type Copy = (typeof COPY)[PrometeoJobCardLocale];

type RawSection = {
  title: string;
  paragraphs: string[];
  tables: string[][][];
  lists: string[];
  pres: string[];
  hrefs: string[];
};

type JobRow = { id?: string; title: string; status?: string; extra: PrometeoJobCardFact[] };
type EvidenceRow = { id?: string; jobTitle?: string; milestone?: string; kind?: string; status?: string };
type BudgetNumbers = { materials?: number; labor?: number; total?: number; jobId?: string; source?: string };
type Proposal = BudgetNumbers & {
  id: string;
  kind: PrometeoJobCardMutationKind;
  milestoneId?: string;
  body?: string;
  projectId?: string;
  confirmText?: string;
};

export function detectPrometeoJobCards(input: PrometeoJobCardInput): PrometeoJobCard[] {
  const reply = input.reply ?? "";
  if (!reply.trim() && !hasStructured(input)) return [];
  const locale = resolveLocale(reply, input.locale);
  const copy = COPY[locale];
  const shareText = reply.trim() ? canonicalPrometeoMessage(reply).whatsapp.trim() : "";
  const knownJobs = (input.knownJobs ?? []).filter((job) => SAFE_JOB_ID.test(job.id) && job.title.trim().length > 0);
  const sections = reply.trim() ? readSections(reply) : [];
  const hrefs = sections.flatMap((section) => section.hrefs);
  const proposals = readProposals(input.proposedActions);
  const cards = [
    ...cardsFromSections(sections, locale, copy, knownJobs, hrefs, shareText),
    ...cardsFromStructured(input, locale, copy, knownJobs, hrefs, shareText),
  ];
  applyMutations(cards, proposals, sections, locale, copy, knownJobs, hrefs, shareText);
  return dedupe(cards).slice(0, MAX_CARDS);
}

/** La fila de acciones en línea no repite un botón que la tarjeta ya confirma. */
export function jobCardHidesInlineAction(
  cards: readonly PrometeoJobCard[],
  action: { id?: string; tool?: string; kind?: string; input?: Record<string, unknown>; milestoneId?: string; body?: string; jobId?: string },
): boolean {
  const tool = action.tool ?? action.kind ?? "";
  return cards.some((card) => card.actions.some((item) => {
    if (!item.requiresConfirmation || item.kind !== tool) return false;
    if (action.id && item.id === action.id) return true;
    if (item.kind === "approve_milestone" || item.kind === "propose_release") {
      const milestoneId = action.milestoneId ?? readString(action.input, "milestoneId");
      return Boolean(milestoneId) && item.input.milestoneId === milestoneId;
    }
    if (item.kind === "send_client_message") {
      const body = action.body ?? readString(action.input, "body");
      return Boolean(body) && item.input.body === body;
    }
    if (item.kind === "save_drawing_budget") {
      const jobId = action.jobId ?? readString(action.input, "jobId");
      return Boolean(jobId) && item.input.jobId === jobId;
    }
    return false;
  }));
}

function hasStructured(input: PrometeoJobCardInput): boolean {
  return (input.executionResults?.length ?? 0) > 0 || (input.blocks?.length ?? 0) > 0 || (input.proposedActions?.length ?? 0) > 0;
}

function resolveLocale(reply: string, hint?: PrometeoJobCardLocale): PrometeoJobCardLocale {
  if (hint === "es" || hint === "en") return hint;
  if (/[áéíóúñ¿¡]/i.test(reply) || /\b(hito|trabajo|presupuesto|evidencia)\b/i.test(reply)) return "es";
  if (/\b(milestone|budget|evidence|schedule)\b/i.test(reply)) return "en";
  return "es";
}

function norm(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9%]+/g, " ").trim();
}

function blankSection(title: string): RawSection {
  return { title, paragraphs: [], tables: [], lists: [], pres: [], hrefs: [] };
}

function hasContent(section: RawSection): boolean {
  return Boolean(section.title || section.paragraphs.length || section.tables.length || section.lists.length || section.pres.length);
}

function readSections(reply: string): RawSection[] {
  const display = decoratePrometeoReply(reply);
  if (shouldRenderPrometeoHtml(display)) return sectionsFromHtml(parsePrometeoHtml(display));
  return sectionsFromMarkdown(display);
}

function sectionsFromHtml(nodes: PrometeoHtmlNode[]): RawSection[] {
  const sections: RawSection[] = [];
  let current = blankSection("");
  const commit = () => {
    if (hasContent(current)) sections.push(current);
    current = blankSection("");
  };
  const visit = (node: PrometeoHtmlNode) => {
    if (node.type === "text") {
      const text = node.text.replace(/\s+/g, " ").trim();
      if (text) current.paragraphs.push(text);
      collectPaths(text, current.hrefs);
      return;
    }
    if (node.href) current.hrefs.push(node.href);
    if (node.tag === "h2") {
      commit();
      current = blankSection(textOf(node).replace(/\s+/g, " ").trim());
      return;
    }
    if (node.tag === "table") {
      const rows = tableRows(node);
      if (rows.length > 0) current.tables.push(rows);
      return;
    }
    if (node.tag === "ul" || node.tag === "ol") {
      for (const child of node.children) {
        if (child.type === "element" && child.tag === "li") {
          const line = textOf(child).replace(/\s+/g, " ").trim();
          if (line) current.lists.push(line);
        }
      }
      return;
    }
    if (node.tag === "pre") {
      const text = textOf(node).trim();
      if (text) current.pres.push(text);
      return;
    }
    for (const child of node.children) visit(child);
  };
  for (const node of nodes) visit(node);
  commit();
  return sections;
}

function sectionsFromMarkdown(source: string): RawSection[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const sections: RawSection[] = [];
  let current = blankSection("");
  const commit = () => {
    if (hasContent(current)) sections.push(current);
    current = blankSection("");
  };
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    const heading = /^(#{1,4})\s+(.*)$/.exec(line.trim());
    if (heading?.[2]) {
      commit();
      current = blankSection(heading[2].replace(/\*\*/g, "").trim());
      index += 1;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index] ?? "")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      const text = code.join("\n").trim();
      if (text) current.pres.push(text);
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      while (index < lines.length && /^\s*\|/.test(lines[index] ?? "")) {
        const cells = splitMarkdownRow(lines[index] ?? "");
        if (!cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s/g, "")))) rows.push(cells);
        index += 1;
      }
      if (rows.length > 0) current.tables.push(rows);
      continue;
    }
    const item = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (item?.[1]) {
      const text = item[1].replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
      if (text) current.lists.push(text);
      index += 1;
      continue;
    }
    const paragraph = line.trim().replace(/\*\*/g, "");
    if (paragraph && /^(trabajos que ya veo|jobs i already see):?$/i.test(paragraph)) {
      commit();
      current = blankSection(paragraph.replace(/:$/, ""));
      index += 1;
      continue;
    }
    if (paragraph) {
      current.paragraphs.push(paragraph);
      collectPaths(paragraph, current.hrefs);
    }
    index += 1;
  }
  commit();
  return sections;
}

function splitMarkdownRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.replace(/\*\*/g, "").replace(/\[(.*?)\]\([^)]*\)/g, "$1").trim());
}

function tableRows(table: PrometeoHtmlNode): string[][] {
  const rows: string[][] = [];
  const walk = (node: PrometeoHtmlNode) => {
    if (node.type !== "element") return;
    if (node.tag === "tr") {
      const cells = node.children
        .filter((child): child is Extract<PrometeoHtmlNode, { type: "element" }> => child.type === "element" && (child.tag === "th" || child.tag === "td"))
        .map((cell) => textOf(cell).replace(/\s+/g, " ").trim());
      if (cells.length > 0) rows.push(cells);
      return;
    }
    node.children.forEach(walk);
  };
  walk(table);
  return rows;
}

function textOf(node: PrometeoHtmlNode): string {
  if (node.type === "text") return node.text;
  return node.children.map(textOf).join(node.tag === "br" ? "\n" : "");
}

function collectPaths(text: string, hrefs: string[]) {
  for (const match of text.matchAll(JOB_PATH)) hrefs.push(match[0]);
}

function kindFromHeading(title: string): PrometeoJobCardKind | null {
  const name = norm(title);
  if (!name) return null;
  if (/evidencias? pendientes|pending evidence/.test(name)) return "evidence";
  if (/prioridad de trabajos|job priority|trabajos activos|active jobs|lista de trabajos|jobs list|trabajos que ya veo|jobs i already see/.test(name)) return "jobs";
  if (/cronograma|milestone schedule|hitos intermedios|intermediate milestones/.test(name)) return "schedule";
  if (/presupuesto|base budget|\bestimado\b|\bestimate\b/.test(name)) return "budget";
  return null;
}

function headerLine(table: string[][]): string {
  return (table[0] ?? []).map(norm).join(" ");
}

function isMaterialsTakeoff(table: string[][]): boolean {
  return /cantidad|quantity|unidad|calibre|gauge/.test(headerLine(table));
}

function isBudgetTable(table: string[][]): boolean {
  if (isMaterialsTakeoff(table)) return false;
  if (/semse/.test(headerLine(table))) return true;
  const first = table.slice(1).map((row) => norm(row[0] ?? ""));
  const materials = first.some((cell) => /^(materiales|materials)$/.test(cell));
  const labor = first.some((cell) => /mano de obra|^labor$/.test(cell));
  const total = first.some((cell) => /^total$/.test(cell));
  return materials && (labor || total);
}

function isScheduleTable(table: string[][]): boolean {
  const head = headerLine(table);
  if (/hito|milestone/.test(head) && /fecha|start|\bend\b|\bdate\b|%|monto|amount|estado|status/.test(head)) return true;
  return /%/.test(head) && /fecha|\bdate\b/.test(head) && !/material|semse|evidencia|evidence/.test(head);
}

function isJobsTable(table: string[][]): boolean {
  const head = headerLine(table);
  if (/hito|milestone|evidencia|evidence|material|semse|importe|amount|cantidad|quantity/.test(head)) return false;
  return /\btrabajo\b|\bjob\b|\bproyecto\b|\bproject\b/.test(head) && /\bestado\b|\bstatus\b/.test(head);
}

function isEvidenceTable(table: string[][]): boolean {
  const head = headerLine(table);
  return /evidencia|evidence/.test(head) && /trabajo|\bjob\b|estado|status|hito|milestone|tipo|kind/.test(head);
}

function classifySection(section: RawSection): PrometeoJobCardKind | null {
  const titled = kindFromHeading(section.title);
  if (titled === "budget") return section.tables.some(isBudgetTable) ? "budget" : null;
  if (titled === "schedule") return section.tables.some(isScheduleTable) ? "schedule" : null;
  if (titled === "jobs") return section.tables.some(isJobsTable) || section.lists.some((line) => jobLine(line) !== null) ? "jobs" : null;
  if (titled === "evidence") return section.tables.some(isEvidenceTable) || section.lists.some((line) => evidenceLine(line) !== null) ? "evidence" : null;
  if (section.tables.some(isScheduleTable)) return "schedule";
  if (section.tables.some(isBudgetTable)) return "budget";
  if (section.tables.some(isEvidenceTable)) return "evidence";
  if (section.tables.some(isJobsTable)) return "jobs";
  return null;
}

function cardsFromSections(
  sections: RawSection[],
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard[] {
  const cards: PrometeoJobCard[] = [];
  sections.forEach((section, sectionIndex) => {
    const kind = classifySection(section);
    if (!kind) return;
    if (kind === "jobs") cards.push(...jobCardsFromSection(section, sectionIndex, locale, copy, knownJobs, hrefs, shareText));
    if (kind === "evidence") cards.push(...evidenceCardsFromSection(section, sectionIndex, locale, copy, knownJobs, hrefs, shareText));
    if (kind === "schedule") {
      const card = scheduleCardFromSection(section, sectionIndex, locale, copy, knownJobs, hrefs, shareText);
      if (card) cards.push(card);
    }
    if (kind === "budget") {
      const card = budgetCardFromSection(section, sectionIndex, locale, copy, knownJobs, hrefs, shareText);
      if (card) cards.push(card);
    }
  });
  return cards;
}

function jobLine(line: string): { title: string; status?: string } | null {
  const cleaned = line.replace(/\*\*/g, "").trim();
  const dash = /^(.{2,120}?)\s+[—–-]\s+(.{2,80})$/.exec(cleaned);
  if (dash?.[1] && dash[2]) return { title: dash[1].trim(), status: dash[2].trim() };
  const paren = /^(.{2,120}?)\s+\(([^)]{2,40})\)$/.exec(cleaned);
  if (paren?.[1] && paren[2]) return { title: paren[1].trim(), status: paren[2].trim() };
  return null;
}

function jobCardsFromSection(
  section: RawSection,
  sectionIndex: number,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard[] {
  const rows: JobRow[] = [];
  for (const table of section.tables.filter(isJobsTable)) rows.push(...jobRowsFromTable(table));
  if (rows.length === 0) {
    for (const line of section.lists) {
      const parsed = jobLine(line);
      if (parsed) rows.push({ title: parsed.title, status: parsed.status, extra: [] });
    }
  }
  return rows.slice(0, MAX_CARDS).map((row, index) => {
    const known = matchKnown(row.title, knownJobs);
    const jobId = row.id ?? known?.id ?? null;
    const facts = [...row.extra];
    if (row.status) facts.push({ label: copy.status, value: row.status });
    else if (known?.status) facts.push({ label: copy.status, value: known.status });
    return finishCard({
      id: `job-card-jobs-${sectionIndex}-${index}`,
      kind: "jobs",
      title: row.title,
      jobId,
      facts: facts.slice(0, MAX_FACTS),
      locale,
      copy,
      hrefs: [...section.hrefs, ...hrefs],
      shareText,
    });
  });
}

function jobRowsFromTable(table: string[][]): JobRow[] {
  const headers = table[0] ?? [];
  return table.slice(1).flatMap((row) => {
    const cells = headers.map((header, index) => ({ header, name: norm(header), value: (row[index] ?? "").trim() }));
    const title = cells.find((cell) => /\btrabajo\b|\bjob\b|\bproyecto\b|\bproject\b|\bnombre\b|\btitle\b/.test(cell.name) && !/estado|status|id/.test(cell.name));
    const status = cells.find((cell) => /estado|status/.test(cell.name));
    const id = cells.find((cell) => cell.name === "id" || cell.name === "job id" || cell.name === "trabajo id");
    if (!title?.value) return [];
    const extra = cells
      .filter((cell) => cell !== title && cell !== status && cell !== id && cell.header && cell.value)
      .map((cell) => ({ label: cell.header, value: cell.value }));
    const jobId = id?.value && SAFE_JOB_ID.test(id.value) ? id.value : undefined;
    return [{ id: jobId, title: title.value, status: status?.value || undefined, extra }];
  });
}

function evidenceLine(line: string): EvidenceRow | null {
  if (!/(?:^|\s)id=|(?:trabajo|job)\s*=/.test(line)) return null;
  const id = /(?:^|\s)id=([A-Za-z0-9_-]{2,64})/.exec(line)?.[1];
  const jobTitle = /(?:trabajo|job)\s*=\s*"([^"]+)"/.exec(line)?.[1]?.trim();
  const milestone = /(?:hito|milestone)\s*=\s*"([^"]+)"/.exec(line)?.[1]?.trim();
  const kind = /(?:tipo|kind)\s*=\s*([A-Za-z0-9_-]{2,24})/.exec(line)?.[1];
  const status = /(?:analisis|analysis|estado|status)\s*=\s*([A-Za-z0-9_-]{2,32})/.exec(line)?.[1];
  if (!id && !jobTitle) return null;
  return { id, jobTitle, milestone, kind, status };
}

function evidenceCardsFromSection(
  section: RawSection,
  sectionIndex: number,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard[] {
  const items: EvidenceRow[] = [];
  for (const table of section.tables.filter(isEvidenceTable)) items.push(...evidenceRowsFromTable(table, locale, copy));
  for (const line of section.lists) {
    const parsed = evidenceLine(line);
    if (parsed) items.push(parsed);
  }
  return evidenceCards(items, `evidence-${sectionIndex}`, locale, copy, knownJobs, [...section.hrefs, ...hrefs], shareText);
}

function evidenceRowsFromTable(table: string[][], locale: PrometeoJobCardLocale, copy: Copy): EvidenceRow[] {
  const headers = table[0] ?? [];
  return table.slice(1).flatMap((row) => {
    const cells = headers.map((header, index) => ({ header, name: norm(header), value: cellValue(row[index] ?? "", locale, copy) }));
    const job = cells.find((cell) => /trabajo|\bjob\b/.test(cell.name));
    const milestone = cells.find((cell) => /hito|milestone/.test(cell.name));
    const status = cells.find((cell) => /estado|status|analisis|analysis/.test(cell.name));
    const kind = cells.find((cell) => /tipo|kind/.test(cell.name));
    const id = cells.find((cell) => cell.name === "id");
    const jobTitle = job && job.value !== copy.verify ? job.value : undefined;
    const evidenceId = id && id.value !== copy.verify && SAFE_JOB_ID.test(id.value) ? id.value : undefined;
    if (!jobTitle && !evidenceId) return [];
    return [{
      id: evidenceId,
      jobTitle,
      milestone: milestone && milestone.value !== copy.verify ? milestone.value : undefined,
      kind: kind && kind.value !== copy.verify ? kind.value : undefined,
      status: status && status.value !== copy.verify ? status.value : undefined,
    }];
  });
}

function evidenceCards(
  items: EvidenceRow[],
  idPrefix: string,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard[] {
  const groups = new Map<string, { title: string; jobId: string | null; facts: PrometeoJobCardFact[] }>();
  for (const item of items) {
    const title = item.jobTitle || item.id;
    if (!title) continue;
    const known = item.jobTitle ? matchKnown(item.jobTitle, knownJobs) : null;
    const key = known?.id ?? norm(title);
    const current = groups.get(key) ?? { title: item.jobTitle || title, jobId: known?.id ?? null, facts: [] };
    const bits = [item.kind, item.milestone, item.status, item.jobTitle ? item.id : undefined].filter((bit): bit is string => Boolean(bit));
    const value = [...new Set(bits)].join(" · ");
    if (value && current.facts.length < MAX_FACTS) current.facts.push({ label: item.id || copy.evidence, value });
    groups.set(key, current);
  }
  return [...groups.values()].slice(0, MAX_CARDS).map((group, index) => finishCard({
    id: `job-card-${idPrefix}-${index}`,
    kind: "evidence",
    title: group.title,
    jobId: group.jobId,
    facts: group.facts,
    locale,
    copy,
    hrefs,
    shareText,
  }));
}

function scheduleCardFromSection(
  section: RawSection,
  sectionIndex: number,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard | null {
  const table = section.tables.find(isScheduleTable);
  if (!table) return null;
  const headers = table[0] ?? [];
  const facts = table.slice(1).flatMap((row) => {
    const fact = scheduleFact(headers, row, locale, copy);
    return fact ? [fact] : [];
  }).slice(0, MAX_FACTS);
  if (facts.length === 0) return null;
  const named = workName(section);
  const title = named || section.title || copy.schedule;
  const known = matchKnown(named || title, knownJobs);
  return finishCard({
    id: `job-card-schedule-${sectionIndex}`,
    kind: "schedule",
    title,
    jobId: known?.id ?? null,
    facts,
    locale,
    copy,
    hrefs: [...section.hrefs, ...hrefs],
    shareText,
  });
}

function scheduleFact(headers: string[], row: string[], locale: PrometeoJobCardLocale, copy: Copy): PrometeoJobCardFact | null {
  const cells = headers.map((header, index) => ({ header, name: norm(header), value: (row[index] ?? "").trim() }));
  if (cells.every((cell) => !cell.value)) return null;
  const indexCell = cells.find((cell) => cell.name === "#" || cell.name === "n");
  const title = cells.find((cell) => /hito|milestone|nombre|name|avance/.test(cell.name) && !/fecha|date|start|end|estado|status|monto|amount/.test(cell.name));
  const rest = cells.filter((cell) => cell !== title && cell !== indexCell && cell.header);
  const label = [indexCell?.value, title ? cellValue(title.value, locale, copy) : ""].filter(Boolean).join(". ") || copy.verify;
  const value = rest.map((cell) => cellValue(cell.value, locale, copy)).join(" · ");
  if (!value) return null;
  return { label, value };
}

function budgetCardFromSection(
  section: RawSection,
  sectionIndex: number,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard | null {
  const table = section.tables.find(isBudgetTable);
  if (!table) return null;
  const facts = table.slice(1).flatMap((row) => {
    const label = (row[0] ?? "").trim();
    if (!label) return [];
    return [{ label, value: cellValue(row[1] ?? "", locale, copy) }];
  }).slice(0, MAX_FACTS);
  if (facts.length === 0) return null;
  const named = workName(section);
  const title = named || section.title || copy.budget;
  const known = matchKnown(named || "", knownJobs);
  return finishCard({
    id: `job-card-budget-${sectionIndex}`,
    kind: "budget",
    title,
    jobId: known?.id ?? null,
    facts,
    locale,
    copy,
    hrefs: [...section.hrefs, ...hrefs],
    shareText,
  });
}

function workName(section: RawSection): string | null {
  for (const paragraph of section.paragraphs) {
    const match = /(?:^|\b)(?:trabajo|work)\s*:\s*([^.]{2,80})/i.exec(paragraph);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function cellValue(value: string, locale: PrometeoJobCardLocale, copy: Copy): string {
  const trimmed = value.trim();
  if (!trimmed) return copy.verify;
  if (locale === "en" && trimmed === COPY.es.verify) return copy.verify;
  if (locale === "es" && trimmed === COPY.en.verify) return copy.verify;
  return trimmed;
}

function matchKnown(title: string, jobs: PrometeoKnownJob[]): PrometeoKnownJob | null {
  const key = norm(title);
  if (key.length < 2) return null;
  const hits = jobs.filter((job) => norm(job.title) === key);
  return hits.length === 1 ? hits[0] ?? null : null;
}

function hrefForJob(jobId: string | null, hrefs: string[]): string | null {
  if (!jobId || !SAFE_JOB_ID.test(jobId)) return null;
  const specific = hrefs
    .map((href) => safePrometeoHref(href))
    .find((href) => href?.endsWith(`/${jobId}`) || href?.includes(`/${jobId}/`));
  if (specific) return specific;
  return safePrometeoHref(`/jobs/${jobId}`);
}

function finishCard(input: {
  id: string;
  kind: PrometeoJobCardKind;
  title: string;
  jobId: string | null;
  facts: PrometeoJobCardFact[];
  locale: PrometeoJobCardLocale;
  copy: Copy;
  hrefs: string[];
  shareText: string;
}): PrometeoJobCard {
  const href = hrefForJob(input.jobId, input.hrefs);
  const actions: PrometeoJobCardAction[] = [];
  if (href) actions.push({ id: `${input.id}-open`, kind: "open_job", label: input.copy.open, href, requiresConfirmation: false });
  actions.push({ id: `${input.id}-pdf`, kind: "export_pdf", label: input.copy.pdf, requiresConfirmation: false });
  if (input.shareText) actions.push({ id: `${input.id}-share`, kind: "share_whatsapp", label: input.copy.share, text: input.shareText, requiresConfirmation: false });
  return { id: input.id, kind: input.kind, title: input.title, jobId: input.jobId, facts: input.facts.slice(0, MAX_FACTS), actions };
}

function cardsFromStructured(
  input: PrometeoJobCardInput,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard[] {
  const cards: PrometeoJobCard[] = [];
  const results = [
    ...(input.executionResults ?? []),
    ...resultsFromBlocks(input.blocks),
  ];
  results.forEach((result, index) => {
    if (result.status === "failed" || result.status === "blocked") return;
    const namespace = result.namespace ?? "";
    const tool = result.tool ?? "";
    const unwrapped = unwrapOutput(result.output);
    const outputKind = unwrapped.kind;
    if (isJobResult(namespace, tool, outputKind)) {
      const jobs = asJobs(unwrapped.data);
      jobs.slice(0, MAX_CARDS).forEach((job, jobIndex) => {
        const facts: PrometeoJobCardFact[] = [];
        if (job.status) facts.push({ label: copy.status, value: job.status });
        if (job.deadline) facts.push({ label: locale === "en" ? "Deadline" : "Fecha", value: job.deadline });
        if (job.budgetMin !== undefined || job.budgetMax !== undefined) {
          const min = job.budgetMin !== undefined ? String(job.budgetMin) : copy.verify;
          const max = job.budgetMax !== undefined ? String(job.budgetMax) : copy.verify;
          facts.push({ label: locale === "en" ? "Budget" : "Presupuesto", value: min === max ? min : `${min} – ${max}` });
        }
        cards.push(finishCard({
          id: `job-card-result-${index}-${jobIndex}`,
          kind: "jobs",
          title: job.title,
          jobId: job.id,
          facts,
          locale,
          copy,
          hrefs,
          shareText,
        }));
      });
    }
    if (isEvidenceResult(tool, outputKind)) {
      cards.push(...evidenceCards(asEvidence(unwrapped.data), `result-evidence-${index}`, locale, copy, knownJobs, hrefs, shareText));
    }
    if (isMilestoneResult(namespace, tool, outputKind)) {
      const card = scheduleCardFromMilestones(asMilestones(unwrapped.data), index, locale, copy, knownJobs, hrefs, shareText);
      if (card) cards.push(card);
    }
    if (isBudgetResult(tool, outputKind)) {
      const card = budgetCardFromNumbers(asBudget(unwrapped.data), `result-budget-${index}`, locale, copy, knownJobs, hrefs, shareText);
      if (card) cards.push(card);
    }
  });
  return cards;
}

function resultsFromBlocks(blocks: PrometeoJobCardInput["blocks"]): NonNullable<PrometeoJobCardInput["executionResults"]> {
  const results: NonNullable<PrometeoJobCardInput["executionResults"]>[number][] = [];
  for (const block of blocks ?? []) {
    if (block.type !== "tool_execution_results") continue;
    const payload = record(block.payload);
    const list = payload?.results;
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const row = record(item);
      if (!row) continue;
      results.push({
        id: typeof row.id === "string" ? row.id : undefined,
        namespace: typeof row.namespace === "string" ? row.namespace : undefined,
        tool: typeof row.tool === "string" ? row.tool : undefined,
        status: typeof row.status === "string" ? row.status : undefined,
        output: row.output,
      });
    }
  }
  return results;
}

function unwrapOutput(output: unknown): { kind: string; data: unknown } {
  const row = record(output);
  if (!row) return { kind: "", data: output };
  const kind = typeof row.outputKind === "string" ? row.outputKind : "";
  if ("data" in row) return { kind, data: row.data };
  if ("legacyJson" in row) return { kind, data: row.legacyJson };
  return { kind, data: output };
}

function isJobResult(namespace: string, tool: string, outputKind: string): boolean {
  if (tool === "list_jobs") return true;
  if (/JobRecord/.test(outputKind)) return true;
  return namespace === "jobs" && /^(list|get)/.test(tool);
}

function isEvidenceResult(tool: string, outputKind: string): boolean {
  return /evidence/i.test(tool) || /Evidence/.test(outputKind);
}

function isMilestoneResult(namespace: string, tool: string, outputKind: string): boolean {
  return namespace === "milestones" || /milestone/i.test(tool) || /Milestone/.test(outputKind);
}

function isBudgetResult(tool: string, outputKind: string): boolean {
  return /budget|estimate/i.test(tool) || /Budget|Estimate/.test(outputKind);
}

function asJobs(data: unknown): Array<{ id: string; title: string; status?: string; deadline?: string; budgetMin?: number; budgetMax?: number }> {
  const list = arrayFrom(data, ["jobs", "items", "results"]) ?? (record(data) && asJob(data) ? [data] : []);
  return list.flatMap((item) => {
    const job = asJob(item);
    return job ? [job] : [];
  });
}

function asJob(value: unknown): { id: string; title: string; status?: string; deadline?: string; budgetMin?: number; budgetMax?: number } | null {
  const row = record(value);
  if (!row) return null;
  const id = typeof row.id === "string" ? row.id.trim() : "";
  const title = typeof row.title === "string" ? row.title.trim() : "";
  if (!SAFE_JOB_ID.test(id) || title.length < 2) return null;
  const status = typeof row.status === "string" && row.status.trim() ? row.status.trim() : undefined;
  const deadline = typeof row.deadline === "string" && row.deadline.trim() ? row.deadline.trim() : undefined;
  const budgetMin = finiteNumber(row.budgetMin);
  const budgetMax = finiteNumber(row.budgetMax);
  return { id, title, status, deadline, budgetMin, budgetMax };
}

function asEvidence(data: unknown): EvidenceRow[] {
  const list = arrayFrom(data, ["items", "evidence", "results"]) ?? [];
  return list.flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const id = typeof row.id === "string" && SAFE_JOB_ID.test(row.id) ? row.id : undefined;
    const jobTitle = typeof row.jobTitle === "string" && row.jobTitle.trim() ? row.jobTitle.trim() : undefined;
    if (!id && !jobTitle) return [];
    return [{
      id,
      jobTitle,
      milestone: typeof row.milestoneTitle === "string" && row.milestoneTitle.trim() ? row.milestoneTitle.trim() : undefined,
      kind: typeof row.kind === "string" && row.kind.trim() ? row.kind.trim() : undefined,
      status: typeof row.analysisStatus === "string" && row.analysisStatus.trim()
        ? row.analysisStatus.trim()
        : typeof row.status === "string" && row.status.trim() ? row.status.trim() : undefined,
    }];
  });
}

function asMilestones(data: unknown): Array<{ id?: string; title: string; start?: string; end?: string; percent?: string; amount?: string; status?: string; jobId?: string; jobTitle?: string }> {
  const list = arrayFrom(data, ["milestones", "items", "results"]) ?? [];
  return list.flatMap((item) => {
    const row = record(item);
    if (!row || typeof row.title !== "string" || row.title.trim().length < 2) return [];
    const id = typeof row.id === "string" && MILESTONE_ID.test(row.id) ? row.id : undefined;
    const jobId = typeof row.jobId === "string" && SAFE_JOB_ID.test(row.jobId) ? row.jobId : undefined;
    return [{
      id,
      title: row.title.trim(),
      start: typeof row.start === "string" ? row.start : undefined,
      end: typeof row.end === "string" ? row.end : undefined,
      percent: row.percent !== undefined && (typeof row.percent === "number" || typeof row.percent === "string") ? String(row.percent) : undefined,
      amount: row.amount !== undefined && (typeof row.amount === "number" || typeof row.amount === "string") ? String(row.amount) : undefined,
      status: typeof row.status === "string" ? row.status : undefined,
      jobId,
      jobTitle: typeof row.jobTitle === "string" ? row.jobTitle : undefined,
    }];
  });
}

function scheduleCardFromMilestones(
  milestones: ReturnType<typeof asMilestones>,
  index: number,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard | null {
  if (milestones.length === 0) return null;
  const named = milestones.find((item) => item.jobTitle)?.jobTitle;
  const jobId = milestones.find((item) => item.jobId)?.jobId ?? (named ? matchKnown(named, knownJobs)?.id : undefined) ?? null;
  const facts = milestones.slice(0, MAX_FACTS).map((item) => {
    const bits = [item.start, item.end, item.percent ? `${item.percent}%` : undefined, item.amount, item.status].filter((bit): bit is string => Boolean(bit));
    return { label: item.title, value: bits.join(" · ") || copy.verify };
  });
  const card = finishCard({
    id: `job-card-milestones-${index}`,
    kind: "schedule",
    title: named || copy.schedule,
    jobId,
    facts,
    locale,
    copy,
    hrefs,
    shareText,
  });
  for (const item of milestones) {
    if (!item.id) continue;
    card.actions.push(mutationAction({
      id: `${card.id}-approve-${item.id}`,
      kind: "approve_milestone",
      label: copy.approve,
      confirmText: copy.confirmApprove,
      registryNamespace: "milestones",
      registryTool: "approve",
      input: { milestoneId: item.id },
    }));
  }
  return card;
}

function asBudget(data: unknown): BudgetNumbers | null {
  const row = record(data);
  if (!row) return null;
  const nested = record(row.budget) ?? record(row.saveBudget) ?? row;
  const materials = finiteNumber(nested.materials);
  const labor = finiteNumber(nested.labor);
  const total = finiteNumber(nested.total);
  if (materials === undefined && labor === undefined && total === undefined) return null;
  const jobId = typeof nested.jobId === "string" && SAFE_JOB_ID.test(nested.jobId)
    ? nested.jobId
    : typeof row.jobId === "string" && SAFE_JOB_ID.test(row.jobId) ? row.jobId : undefined;
  const source = typeof nested.source === "string" && nested.source.trim()
    ? nested.source.trim()
    : typeof row.source === "string" && row.source.trim() ? row.source.trim() : undefined;
  return { materials, labor, total, jobId, source };
}

function budgetCardFromNumbers(
  budget: BudgetNumbers | null,
  id: string,
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
): PrometeoJobCard | null {
  if (!budget) return null;
  if (budget.materials === undefined && budget.labor === undefined && budget.total === undefined) return null;
  const known = budget.jobId ? knownJobs.find((job) => job.id === budget.jobId) : undefined;
  const facts: PrometeoJobCardFact[] = [
    { label: locale === "en" ? "Materials" : "Materiales", value: budget.materials !== undefined ? String(budget.materials) : copy.verify },
    { label: locale === "en" ? "Labor" : "Mano de obra", value: budget.labor !== undefined ? String(budget.labor) : copy.verify },
    { label: "Total", value: budget.total !== undefined ? String(budget.total) : copy.verify },
  ];
  return finishCard({
    id: `job-card-${id}`,
    kind: "budget",
    title: known?.title || copy.budget,
    jobId: budget.jobId ?? null,
    facts,
    locale,
    copy,
    hrefs,
    shareText,
  });
}

function applyMutations(
  cards: PrometeoJobCard[],
  proposals: Proposal[],
  sections: RawSection[],
  locale: PrometeoJobCardLocale,
  copy: Copy,
  knownJobs: PrometeoKnownJob[],
  hrefs: string[],
  shareText: string,
) {
  const schedule = cards.find((card) => card.kind === "schedule");
  const host = schedule ?? cards.find((card) => card.kind === "budget") ?? cards[0];
  for (const proposal of proposals) {
    if (proposal.kind === "save_drawing_budget") {
      let budget = cards.find((card) => card.kind === "budget" && (card.jobId === proposal.jobId || card.jobId === null));
      if (!budget && (proposal.materials !== undefined || proposal.labor !== undefined || proposal.total !== undefined)) {
        const created = budgetCardFromNumbers(proposal, `proposal-${proposal.id}`, locale, copy, knownJobs, hrefs, shareText);
        if (created) {
          cards.push(created);
          budget = created;
        }
      }
      if (budget && proposal.jobId && !budget.jobId) {
        budget.jobId = proposal.jobId;
        ensureOpen(budget, hrefs, copy);
      }
      if (!budget || !completeBudget(proposal)) continue;
      pushMutation(budget, mutationAction({
        id: proposal.id,
        kind: "save_drawing_budget",
        label: copy.save,
        confirmText: proposal.confirmText || copy.confirmSave,
        registryNamespace: "jobs",
        registryTool: "save_drawing_budget",
        input: {
          jobId: proposal.jobId,
          materials: proposal.materials,
          labor: proposal.labor,
          total: proposal.total,
          source: proposal.source,
        },
      }));
      continue;
    }
    if (!host) continue;
    if (proposal.kind === "approve_milestone" && proposal.milestoneId && schedule) {
      pushMutation(schedule, mutationAction({
        id: proposal.id,
        kind: "approve_milestone",
        label: copy.approve,
        confirmText: proposal.confirmText || copy.confirmApprove,
        registryNamespace: "milestones",
        registryTool: "approve",
        input: { milestoneId: proposal.milestoneId },
      }));
    }
    if (proposal.kind === "propose_release" && proposal.milestoneId && schedule) {
      pushMutation(schedule, mutationAction({
        id: proposal.id,
        kind: "propose_release",
        label: copy.release,
        confirmText: proposal.confirmText || copy.confirmRelease,
        registryNamespace: "payments",
        registryTool: "propose_release",
        input: { milestoneId: proposal.milestoneId },
      }));
    }
    if (proposal.kind === "send_client_message" && proposal.body) {
      pushMutation(host, mutationAction({
        id: proposal.id,
        kind: "send_client_message",
        label: copy.send,
        confirmText: proposal.confirmText || copy.confirmSend,
        registryNamespace: "communications",
        registryTool: "send_client_message",
        input: { body: proposal.body, ...(proposal.projectId ? { projectId: proposal.projectId } : {}), ...(proposal.jobId ? { jobId: proposal.jobId } : {}) },
      }));
    }
  }
  if (schedule) {
    const milestoneIds = milestoneIdsIn(sections);
    for (const milestoneId of milestoneIds) {
      if (schedule.actions.some((action) => action.requiresConfirmation && action.kind === "approve_milestone" && action.input.milestoneId === milestoneId)) continue;
      pushMutation(schedule, mutationAction({
        id: `${schedule.id}-approve-${milestoneId}`,
        kind: "approve_milestone",
        label: copy.approve,
        confirmText: copy.confirmApprove,
        registryNamespace: "milestones",
        registryTool: "approve",
        input: { milestoneId },
      }));
    }
    const message = clientMessage(sections);
    if (message && !schedule.actions.some((action) => action.requiresConfirmation && action.kind === "send_client_message")) {
      pushMutation(schedule, mutationAction({
        id: `${schedule.id}-send`,
        kind: "send_client_message",
        label: copy.send,
        confirmText: copy.confirmSend,
        registryNamespace: "communications",
        registryTool: "send_client_message",
        input: { body: message },
      }));
    }
  }
}

function ensureOpen(card: PrometeoJobCard, hrefs: string[], copy: Copy) {
  if (card.actions.some((action) => action.kind === "open_job")) return;
  const href = hrefForJob(card.jobId, hrefs);
  if (!href) return;
  card.actions.unshift({ id: `${card.id}-open`, kind: "open_job", label: copy.open, href, requiresConfirmation: false });
}

function completeBudget(proposal: Proposal): proposal is Proposal & { jobId: string; materials: number; labor: number; total: number; source: string } {
  return Boolean(proposal.jobId && proposal.source && proposal.materials !== undefined && proposal.labor !== undefined && proposal.total !== undefined);
}

function mutationAction(action: Omit<Extract<PrometeoJobCardAction, { requiresConfirmation: true }>, "requiresConfirmation">): PrometeoJobCardAction {
  return { ...action, requiresConfirmation: true };
}

function pushMutation(card: PrometeoJobCard, action: PrometeoJobCardAction) {
  if (!action.requiresConfirmation) return;
  const exists = card.actions.some((item) => item.requiresConfirmation && item.kind === action.kind && item.input.milestoneId === action.input.milestoneId && item.input.jobId === action.input.jobId && item.input.body === action.input.body);
  if (!exists) card.actions.push(action);
}

function milestoneIdsIn(sections: RawSection[]): string[] {
  const found = new Set<string>();
  const text = sections.flatMap((section) => [section.title, ...section.paragraphs, ...section.lists, ...section.pres]).join("\n");
  for (const match of text.matchAll(/(?:hito|milestone)(?:\s+id)?\s+#?\s*([A-Za-z0-9_.:-]{4,64})/gi)) {
    const id = match[1] ?? "";
    if (MILESTONE_ID.test(id)) found.add(id);
  }
  return [...found].slice(0, 4);
}

function clientMessage(sections: RawSection[]): string | null {
  const section = sections.find((item) => /confirmacion|confirmation|mensaje para el cliente|message for the client/.test(norm(item.title)));
  const text = section?.pres.find((item) => item.trim().length >= 8)?.trim();
  return text ? text.slice(0, 500) : null;
}

function readProposals(actions: PrometeoJobCardInput["proposedActions"]): Proposal[] {
  const proposals: Proposal[] = [];
  for (const action of actions ?? []) {
    const tool = action.tool ?? "";
    const kind = mutationKind(action.namespace ?? "", tool);
    if (!kind || !action.id) continue;
    const input = record(action.input) ?? {};
    const registryNamespace = typeof input.registryNamespace === "string" ? input.registryNamespace : defaultRegistry(kind).namespace;
    const registryTool = typeof input.registryTool === "string" ? input.registryTool : defaultRegistry(kind).tool;
    const expected = defaultRegistry(kind);
    if (registryNamespace !== expected.namespace || registryTool !== expected.tool) continue;
    const milestoneId = readString(input, "milestoneId");
    const jobId = readString(input, "jobId");
    proposals.push({
      id: action.id,
      kind,
      milestoneId: milestoneId && MILESTONE_ID.test(milestoneId) ? milestoneId : undefined,
      body: typeof input.body === "string" && input.body.trim() ? input.body.trim().slice(0, 500) : undefined,
      projectId: readString(input, "projectId"),
      jobId: jobId && SAFE_JOB_ID.test(jobId) ? jobId : undefined,
      materials: finiteNumber(input.materials),
      labor: finiteNumber(input.labor),
      total: finiteNumber(input.total),
      source: typeof input.source === "string" && input.source.trim() ? input.source.trim().slice(0, 80) : undefined,
      confirmText: typeof input.confirmText === "string" && input.confirmText.trim() ? input.confirmText.trim().slice(0, 240) : undefined,
    });
  }
  return proposals;
}

function mutationKind(namespace: string, tool: string): PrometeoJobCardMutationKind | null {
  if (tool === "approve_milestone" || (namespace === "milestones" && tool === "approve")) return "approve_milestone";
  if (tool === "send_client_message" || (namespace === "communications" && tool === "send_client_message")) return "send_client_message";
  if (tool === "propose_release" || (namespace === "payments" && tool === "propose_release")) return "propose_release";
  if (tool === "save_drawing_budget" || (namespace === "jobs" && tool === "save_drawing_budget")) return "save_drawing_budget";
  return null;
}

function defaultRegistry(kind: PrometeoJobCardMutationKind): { namespace: "milestones" | "communications" | "payments" | "jobs"; tool: "approve" | "send_client_message" | "propose_release" | "save_drawing_budget" } {
  if (kind === "approve_milestone") return { namespace: "milestones", tool: "approve" };
  if (kind === "send_client_message") return { namespace: "communications", tool: "send_client_message" };
  if (kind === "propose_release") return { namespace: "payments", tool: "propose_release" };
  return { namespace: "jobs", tool: "save_drawing_budget" };
}

function dedupe(cards: PrometeoJobCard[]): PrometeoJobCard[] {
  const seen = new Set<string>();
  const out: PrometeoJobCard[] = [];
  for (const card of cards) {
    const key = card.kind === "budget" ? `budget|${card.jobId ?? "draft"}` : `${card.kind}|${norm(card.title)}|${card.jobId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(card);
  }
  return out;
}

function arrayFrom(data: unknown, keys: string[]): unknown[] | null {
  if (Array.isArray(data)) return data;
  const row = record(data);
  if (!row) return null;
  for (const key of keys) {
    if (Array.isArray(row[key])) return row[key] as unknown[];
  }
  return null;
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readString(input: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = input?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
