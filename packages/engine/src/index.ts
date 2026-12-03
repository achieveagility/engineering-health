export interface Finding {
  ruleId: string;
  item: { label: string; url: string };
  message: string;
  suggestedAction: string;
  since: string;
}

export interface Rule<T> {
  evaluate(item: T, now: Date): Finding | undefined;
}

export function evaluate<T>(items: readonly T[], rules: readonly Rule<T>[], now: Date): Finding[] {
  const findings: Finding[] = [];
  for (const item of items) {
    for (const rule of rules) {
      const finding = rule.evaluate(item, now);
      if (finding) findings.push(finding);
    }
  }
  return findings;
}
