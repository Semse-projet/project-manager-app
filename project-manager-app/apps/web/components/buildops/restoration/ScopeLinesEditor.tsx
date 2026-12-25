"use client";

import { useState } from "react";
import { Ban, ClipboardPaste, Plus, Trash2, Undo2 } from "lucide-react";
import { Button, EmptyState, FeedbackBanner, Input, Select, Textarea } from "@/components/ui";
import {
  emptyLine,
  LINE_GROUPS,
  parseScopeCsv,
  DOUBT_LABEL,
  STATUS_LABEL,
  WORK_LABEL,
  canRemove,
  readAs,
  withGroup,
  workOptions,
  type DraftLine,
  type Lang,
  type LineStatus,
  type WorkState,
} from "@/lib/restoration-estimate-screen";

type Props = {
  lang: Lang;
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  errorFor: (id: string) => string | undefined;
  onBlurField: (id: string) => void;
  listError?: string;
};

type Filter = "all" | LineStatus;

/** One set of inputs: stacked cards under md, a table-like grid from md up. Labels are real in both. */
export function ScopeLinesEditor({ lang, lines, onChange, errorFor, onBlurField, listError }: Props) {
  const es = lang === "es";
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteProblems, setPasteProblems] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>("all");

  // Editing a line read from a PDF counts as reviewing it, so its doubt marks go away.
  const update = (id: string, patch: Partial<DraftLine>) => onChange(lines.map((l) => (l.id === id ? { ...l, ...patch, doubts: undefined } : l)));
  const remove = (id: string) => onChange(lines.filter((l) => l.id !== id));
  const add = () => {
    const next = emptyLine(lines[lines.length - 1]);
    onChange([...lines, next]);
    setFilter("all");
    // Focus the new row's description once it exists.
    requestAnimationFrame(() => document.getElementById(`description-${next.id}`)?.focus());
  };

  function importCsv() {
    const { lines: read, problems } = parseScopeCsv(pasteText);
    setPasteProblems(problems.map((p) => (es ? p.es : p.en)));
    if (read.length === 0) return;
    onChange([...lines, ...read]);
    setPasteText("");
    if (problems.length === 0) setPasteOpen(false);
  }

  const shown = filter === "all" ? lines : lines.filter((l) => l.status === filter);
  const counts = { included: 0, excluded: 0, open: 0 } as Record<LineStatus, number>;
  for (const l of lines) counts[l.status]++;

  const pastePanel = (
    <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--raised)] p-4">
      <Textarea
        id="scope-csv"
        label={es ? "Pega las partidas" : "Paste the lines"}
        hint={es
          ? "Una por fila: número, página, descripción, cantidad, unidad, grupo y estado. Opcionales al final: zona y trabajo hecho. Puedes copiar columnas de una hoja de cálculo."
          : "One per row: number, page, description, quantity, unit, group and status. Optional at the end: room and finished work. You can copy columns from a spreadsheet."}
        rows={6}
        className="font-mono text-[16px] md:text-sm"
        value={pasteText}
        onChange={(e) => setPasteText(e.target.value)}
      />
      {pasteProblems.length > 0 ? (
        <div role="alert" className="grid gap-1 text-sm text-[var(--warn)]">
          <p className="font-semibold">{es ? "Revisa estas filas (las demás se agregaron):" : "Check these rows (the rest were added):"}</p>
          <ul className="list-disc pl-5">{pasteProblems.slice(0, 8).map((p) => <li key={p}>{p}</li>)}</ul>
          {pasteProblems.length > 8 ? <p>{es ? `y ${pasteProblems.length - 8} más` : `and ${pasteProblems.length - 8} more`}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={importCsv} className="min-h-11">{es ? "Agregar partidas" : "Add lines"}</Button>
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setPasteOpen(false); setPasteProblems([]); }}>{es ? "Cerrar" : "Close"}</Button>
      </div>
    </div>
  );

  if (lines.length === 0) {
    return (
      <div className="grid gap-3">
        {pasteOpen ? pastePanel : (
          <EmptyState
            title={es ? "Todavía no hay partidas" : "No lines yet"}
            description={es
              ? "Copia las partidas del documento de alcance. Cada una necesita su número, página y cantidad."
              : "Copy the lines from the scope document. Each needs its number, page and quantity."}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" variant="ghost" className="min-h-11" onClick={() => setPasteOpen(true)}><ClipboardPaste size={16} />{es ? "Pegar partidas" : "Paste lines"}</Button>
                <Button type="button" variant="ghost" className="min-h-11" onClick={add}><Plus size={16} />{es ? "Escribir una partida" : "Type a line"}</Button>
              </div>
            }
          />
        )}
        {listError ? <p id="lines-error" tabIndex={-1} className="text-sm text-[var(--error)] focus:outline-none">{listError}</p> : null}
      </div>
    );
  }

  const filters: Filter[] = ["all", "included", "excluded", "open"];
  const filterLabel = (f: Filter) => (f === "all" ? (es ? `Todas (${lines.length})` : `All (${lines.length})`) : `${STATUS_LABEL[f][lang]} (${counts[f]})`);

  return (
    <div className="grid gap-3">
      <div role="group" aria-label={es ? "Mostrar partidas" : "Show lines"} className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className="min-h-11 rounded-lg border border-[var(--border)] px-3 text-sm text-ink aria-pressed:border-brand aria-pressed:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {filterLabel(f)}
          </button>
        ))}
      </div>

      <div aria-hidden className="hidden gap-2 px-3 text-[0.68rem] font-semibold uppercase tracking-widest text-muted md:grid md:grid-cols-[4.5rem_4.5rem_minmax(0,1fr)_6rem_5rem_11rem_9rem_2.75rem]">
        <span>{es ? "N.º" : "No."}</span><span>{es ? "Pág." : "Page"}</span><span>{es ? "Descripción" : "Description"}</span>
        <span>{es ? "Cantidad" : "Quantity"}</span><span>{es ? "Unidad" : "Unit"}</span><span>{es ? "Grupo" : "Group"}</span><span>{es ? "Estado" : "Status"}</span><span />
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-muted">
          <span>{es ? `Ninguna partida está "${STATUS_LABEL[filter as LineStatus][lang]}".` : `No line is "${STATUS_LABEL[filter as LineStatus][lang]}".`}</span>
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => setFilter("all")}>{es ? "Ver todas" : "Show all"}</Button>
        </div>
      ) : (
        <ol className="grid gap-2">
          {shown.map((l, index) => (
            <li
              key={l.id}
              className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border)] bg-[var(--raised)] p-3 md:grid-cols-[4.5rem_4.5rem_minmax(0,1fr)_6rem_5rem_11rem_9rem_2.75rem] md:items-start md:gap-2 md:border-0 md:bg-transparent md:p-0 md:px-3"
            >
              <LineField lang={lang} line={l} field="item" label={es ? "N.º" : "No."} inputMode="numeric" {...{ errorFor, onBlurField, update }} />
              <LineField lang={lang} line={l} field="page" label={es ? "Página" : "Page"} inputMode="numeric" {...{ errorFor, onBlurField, update }} />
              <div className="col-span-2 md:col-span-1">
                <LineField lang={lang} line={l} field="description" label={es ? "Descripción" : "Description"} {...{ errorFor, onBlurField, update }} />
              </div>
              <LineField lang={lang} line={l} field="quantity" label={es ? "Cantidad" : "Quantity"} inputMode="decimal" {...{ errorFor, onBlurField, update }} />
              <LineField lang={lang} line={l} field="unit" label={es ? "Unidad" : "Unit"} {...{ errorFor, onBlurField, update }} />
              <div className="col-span-2 md:col-span-1">
                <Select
                  id={`group-${l.id}`}
                  label={es ? "Grupo" : "Group"}
                  className="min-h-11 text-[1rem] md:min-h-10 md:text-sm"
                  value={l.group}
                  onChange={(e) => update(l.id, withGroup(l, e.target.value))}
                >
                  {LINE_GROUPS.map((g) => <option key={g.group} value={g.group}>{es ? g.es : g.en}</option>)}
                </Select>
              </div>
              <Select
                id={`status-${l.id}`}
                label={es ? "Estado" : "Status"}
                className="min-h-11 text-[16px] md:text-sm"
                value={l.status}
                onChange={(e) => update(l.id, { status: e.target.value as LineStatus })}
              >
                {(Object.keys(STATUS_LABEL) as LineStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s][lang]}</option>)}
              </Select>
              <div className="flex items-end justify-end md:items-start">
                {/* A line from the document is excluded, never deleted: its number stays accounted for. */}
                <button
                  type="button"
                  onClick={() => (canRemove(l) ? remove(l.id) : update(l.id, { status: l.status === "excluded" ? "included" : "excluded" }))}
                  aria-label={actionLabel(l, l.item || String(index + 1), es)}
                  title={actionLabel(l, l.item || String(index + 1), es)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border)] text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {canRemove(l) ? <Trash2 size={16} aria-hidden /> : l.status === "excluded" ? <Undo2 size={16} aria-hidden /> : <Ban size={16} aria-hidden />}
                </button>
              </div>
              <div className="col-span-2 grid grid-cols-2 gap-3 md:col-span-8 md:grid-cols-[minmax(0,14rem)_minmax(0,14rem)_minmax(0,1fr)] md:items-end md:pb-2">
                <Input
                  id={`zone-${l.id}`}
                  label={es ? "Zona" : "Room"}
                  placeholder={es ? "Toda la obra" : "Whole job"}
                  maxLength={80}
                  className="min-h-11 text-[1rem] md:min-h-10 md:text-sm"
                  value={l.zone}
                  onChange={(e) => update(l.id, { zone: e.target.value })}
                />
                {workOptions(l.group).length > 1 ? (
                  <Select
                    id={`work-${l.id}`}
                    label={es ? "Trabajo hecho" : "Finished work"}
                    className="min-h-11 text-[1rem] md:min-h-10 md:text-sm"
                    value={l.work}
                    onChange={(e) => update(l.id, { work: e.target.value as WorkState })}
                  >
                    {workOptions(l.group).map((w) => <option key={w} value={w}>{WORK_LABEL[w][lang]}</option>)}
                  </Select>
                ) : null}
                {readAs(l, lang) ? <p className="col-span-2 self-center text-xs text-muted md:col-span-1">{readAs(l, lang)}</p> : null}
              </div>
              {l.doubts?.length ? (
                <p className="col-span-2 flex flex-wrap items-center gap-2 text-xs text-[var(--warn)] md:col-span-8">
                  <span className="font-semibold">{es ? "Revisa contra el PDF:" : "Check against the PDF:"}</span>
                  {l.doubts.map((d) => <span key={d} className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5">{DOUBT_LABEL[d]?.[lang] ?? d}</span>)}
                  <span className="text-muted">{es ? "Al editar la partida queda como revisada." : "Editing the line marks it as reviewed."}</span>
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {listError ? <p id="lines-error" tabIndex={-1} className="text-sm text-[var(--error)] focus:outline-none">{listError}</p> : null}
      {pasteOpen ? pastePanel : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" className="min-h-11" onClick={add}><Plus size={16} />{es ? "Agregar partida" : "Add line"}</Button>
        {!pasteOpen ? <Button type="button" variant="ghost" className="min-h-11" onClick={() => setPasteOpen(true)}><ClipboardPaste size={16} />{es ? "Pegar más partidas" : "Paste more lines"}</Button> : null}
      </div>
      {counts.open > 0 ? (
        <FeedbackBanner type="warn" message={es
          ? `${counts.open} partida(s) por confirmar no entran en el precio hasta que decidas si se incluyen.`
          : `${counts.open} line(s) to confirm stay out of the price until you decide whether they are included.`} />
      ) : null}
    </div>
  );
}

function actionLabel(l: DraftLine, name: string, es: boolean): string {
  if (canRemove(l)) return es ? `Quitar partida ${name}` : `Remove line ${name}`;
  if (l.status === "excluded") return es ? `Volver a incluir la partida ${name}` : `Include line ${name} again`;
  return es ? `Excluir partida ${name}` : `Exclude line ${name}`;
}

type FieldProps = {
  lang: Lang;
  line: DraftLine;
  field: "item" | "page" | "description" | "quantity" | "unit";
  label: string;
  inputMode?: "numeric" | "decimal";
  errorFor: (id: string) => string | undefined;
  onBlurField: (id: string) => void;
  update: (id: string, patch: Partial<DraftLine>) => void;
};

function LineField({ line, field, label, inputMode, errorFor, onBlurField, update }: FieldProps) {
  const id = `${field}-${line.id}`;
  return (
    <div className="md:[&_label]:sr-only">
      <Input
        id={id}
        label={label}
        inputMode={inputMode}
        className="min-h-11 text-[1rem] md:min-h-10 md:text-sm"
        value={line[field]}
        error={errorFor(id)}
        onBlur={() => onBlurField(id)}
        onChange={(e) => update(line.id, { [field]: e.target.value })}
      />
    </div>
  );
}
