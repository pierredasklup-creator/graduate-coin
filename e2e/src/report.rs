//! Collects each step of a run and writes REPORT.md and report.json.

use serde_json::json;
use std::path::Path;

#[derive(Clone)]
pub struct Step {
    pub chain: &'static str,
    pub action: String,
    pub id: String,
    pub detail: String,
    pub ok: bool,
}

#[derive(Default)]
pub struct Report {
    pub steps: Vec<Step>,
    pub checks: Vec<(String, bool, String)>,
    pub meta: Vec<(String, String)>,
}

impl Report {
    pub fn step(&mut self, chain: &'static str, action: impl Into<String>, id: impl Into<String>, detail: impl Into<String>) {
        let s = Step { chain, action: action.into(), id: id.into(), detail: detail.into(), ok: true };
        println!("[{:<7}] {:<42} {}  {}", s.chain, s.action, short(&s.id), s.detail);
        self.steps.push(s);
    }
    pub fn check(&mut self, name: impl Into<String>, ok: bool, detail: impl Into<String>) {
        let (n, d) = (name.into(), detail.into());
        println!("[check  ] {} {}  {}", if ok { "PASS" } else { "FAIL" }, n, d);
        self.checks.push((n, ok, d));
    }
    pub fn meta(&mut self, k: impl Into<String>, v: impl Into<String>) {
        self.meta.push((k.into(), v.into()));
    }
    pub fn passed(&self) -> bool {
        !self.checks.is_empty() && self.checks.iter().all(|c| c.1)
    }

    pub fn write(&self, dir: &Path, title: &str, error: Option<&str>) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        let pass = self.passed() && error.is_none();
        let mut md = format!("# {title}\n\n**Result: {}**  \n{} of {} checks passed.\n\n", if pass { "PASS" } else { "FAIL" }, self.checks.iter().filter(|c| c.1).count(), self.checks.len());
        if let Some(e) = error {
            md += &format!("> Run stopped with an error: `{}`\n\n", e.replace('`', "'"));
        }
        if !self.meta.is_empty() {
            md += "| Setting | Value |\n| --- | --- |\n";
            for (k, v) in &self.meta {
                md += &format!("| {k} | `{v}` |\n");
            }
            md += "\n";
        }
        md += "## Checks\n\n| | Check | Detail |\n| --- | --- | --- |\n";
        for (n, ok, d) in &self.checks {
            md += &format!("| {} | {} | {} |\n", if *ok { "PASS" } else { "FAIL" }, n, d);
        }
        md += "\n## Steps, in order\n\n| Chain | Action | Transaction | Detail |\n| --- | --- | --- | --- |\n";
        for s in &self.steps {
            md += &format!("| {} | {} | `{}` | {} |\n", s.chain, s.action, s.id, s.detail);
        }
        std::fs::write(dir.join("REPORT.md"), md)?;
        let j = json!({
            "title": title,
            "pass": pass,
            "error": error,
            "meta": self.meta.iter().map(|(k, v)| json!({"key": k, "value": v})).collect::<Vec<_>>(),
            "checks": self.checks.iter().map(|(n, ok, d)| json!({"check": n, "pass": ok, "detail": d})).collect::<Vec<_>>(),
            "steps": self.steps.iter().map(|s| json!({"chain": s.chain, "action": s.action, "id": s.id, "detail": s.detail})).collect::<Vec<_>>(),
        });
        std::fs::write(dir.join("report.json"), serde_json::to_string_pretty(&j).unwrap())
    }
}

fn short(id: &str) -> String {
    if id.len() > 20 { format!("{}…{}", &id[..8], &id[id.len() - 8..]) } else { id.to_string() }
}
