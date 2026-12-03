import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import * as fs from "fs";
import * as path from "path";
import type { LoadedSkill, SkillFrontmatter } from "./skill.types.js";

const EXCLUDED_DIRS = new Set([".git", ".archive", ".hub"]);
const MAX_BODY_CHARS = 4_000;

function resolveSkillsDir(): string {
  const configured = process.env.SEMSE_SKILLS_DIR?.trim();
  const candidates = [
    configured ? path.resolve(configured) : null,
    path.resolve(process.cwd(), "skills"),
    path.resolve(process.cwd(), "apps/api/skills"),
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]!;
}

@Injectable()
export class SkillLoaderService implements OnModuleInit {
  private readonly logger = new Logger(SkillLoaderService.name);
  private skills: Map<string, LoadedSkill> = new Map();
  private lastLoadAt: number = 0;
  private readonly TTL_MS = 5 * 60 * 1_000; // 5 min cache

  onModuleInit(): void {
    this.reload();
  }

  getAll(): LoadedSkill[] {
    this.maybeReload();
    return [...this.skills.values()].filter((s) => s.state === "active");
  }

  getByName(name: string): LoadedSkill | undefined {
    this.maybeReload();
    return this.skills.get(name);
  }

  reload(): void {
    const skillsDir = resolveSkillsDir();
    if (!fs.existsSync(skillsDir)) {
      this.logger.warn(`[skills] directory not found: ${skillsDir}`);
      return;
    }

    const loaded: LoadedSkill[] = [];
    const entries = fs.readdirSync(skillsDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (EXCLUDED_DIRS.has(entry.name)) continue;

      const skillFile = path.join(skillsDir, entry.name, "SKILL.md");
      if (!fs.existsSync(skillFile)) continue;

      try {
        const raw = fs.readFileSync(skillFile, "utf-8");
        const skill = this.parseSkillFile(raw, skillFile);
        if (skill) loaded.push(skill);
      } catch (err) {
        this.logger.warn(`[skills] failed to parse ${skillFile}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.skills.clear();
    for (const s of loaded) this.skills.set(s.name, s);
    this.lastLoadAt = Date.now();
    this.logger.log(`[skills] loaded ${this.skills.size} skills from ${skillsDir}`);
  }

  private maybeReload(): void {
    if (Date.now() - this.lastLoadAt > this.TTL_MS) this.reload();
  }

  private parseSkillFile(raw: string, filePath: string): LoadedSkill | null {
    const { frontmatter, body } = this.parseFrontmatter(raw);
    if (!frontmatter.name) return null;

    const semse = frontmatter.metadata?.semse ?? {};
    return {
      name: frontmatter.name,
      description: frontmatter.description ?? "",
      version: frontmatter.version ?? "1.0.0",
      tags: semse.tags ?? [],
      intents: semse.intents ?? [],
      relatedSkills: semse.related_skills ?? [],
      agents: semse.agents ?? [],
      body: body.trim().slice(0, MAX_BODY_CHARS),
      filePath,
      state: "active",
    };
  }

  private parseFrontmatter(content: string): { frontmatter: SkillFrontmatter; body: string } {
    const empty = { frontmatter: {} as SkillFrontmatter, body: content };
    if (!content.startsWith("---")) return empty;

    const endIdx = content.indexOf("\n---", 3);
    if (endIdx === -1) return empty;

    const yamlPart = content.slice(3, endIdx).trim();
    const body = content.slice(endIdx + 4).trimStart();

    try {
      // Simple YAML parser (no external dependency for frontmatter)
      const fm = this.simpleYamlParse(yamlPart);
      return { frontmatter: fm as SkillFrontmatter, body };
    } catch {
      return { frontmatter: {} as SkillFrontmatter, body };
    }
  }

  // Minimal indentation-aware YAML parser for the subset used by SKILL.md.
  private simpleYamlParse(yaml: string): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const stack: Array<{ indent: number; value: Record<string, unknown> }> = [
      { indent: -1, value: result },
    ];

    for (const line of yaml.split("\n")) {
      if (!line.trim() || line.trim().startsWith("#")) continue;

      const indent = line.match(/^\s*/)?.[0].replace(/\t/g, "  ").length ?? 0;
      const content = line.trim();
      const colonIdx = content.indexOf(":");
      if (colonIdx === -1) continue;

      while (stack.length > 1 && stack[stack.length - 1]!.indent >= indent) {
        stack.pop();
      }

      const parent = stack[stack.length - 1]!.value;
      const key = content.slice(0, colonIdx).trim();
      const rawValue = content.slice(colonIdx + 1).trim();

      if (!rawValue) {
        const nested: Record<string, unknown> = {};
        parent[key] = nested;
        stack.push({ indent, value: nested });
        continue;
      }

      if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
        parent[key] = rawValue
          .slice(1, -1)
          .split(",")
          .map((value) => value.trim().replace(/^['"]|['"]$/g, ""))
          .filter(Boolean);
        continue;
      }

      parent[key] = rawValue.replace(/^['"]|['"]$/g, "");
    }

    return result;
  }
}
