import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { defaultThresholds } from "@engineering-health/pr-health";
import type { Thresholds } from "@engineering-health/pr-health";

function mapping(value: unknown, name: string, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${name} must be a mapping`);
  }
  const fields = value as Record<string, unknown>;
  for (const key of Object.keys(fields)) {
    if (!keys.includes(key)) throw new Error(`Unknown option ${name}.${key}`);
  }
  return fields;
}

const repositoryPattern = /^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i;

export async function readConfig(path: string): Promise<{
  repositories: string[];
  thresholds: Thresholds;
}> {
  const input = await readFile(path, "utf8");
  const root = mapping(parse(input), "config", ["version", "github", "thresholds"]);
  if (root.version !== 1) throw new Error("config.version must be 1");
  const github = mapping(root.github, "github", ["repositories"]);
  const repositories = github.repositories;
  if (!Array.isArray(repositories) || !repositories.length ||
      !repositories.every((repo): repo is string => typeof repo === "string" &&
        repositoryPattern.test(repo) && !repo.endsWith("/.") && !repo.endsWith("/.."))) {
    throw new Error("github.repositories must be a non-empty list of owner/repo names");
  }
  if (new Set(repositories.map(repo => repo.toLowerCase())).size !== repositories.length) {
    throw new Error("github.repositories contains duplicate names");
  }
  const thresholds = { ...defaultThresholds };
  const overrides = root.thresholds === undefined
    ? {}
    : mapping(root.thresholds, "thresholds", Object.keys(defaultThresholds));
  for (const key of Object.keys(defaultThresholds) as (keyof Thresholds)[]) {
    if (!Object.hasOwn(overrides, key)) continue;
    const days = overrides[key];
    if (typeof days !== "number" || !Number.isSafeInteger(days) || days < 1) {
      throw new Error(`thresholds.${key} must be a positive whole number of days`);
    }
    thresholds[key] = days;
  }
  return { repositories, thresholds };
}
