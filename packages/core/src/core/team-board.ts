// What an agent and its sub-agents share while they work side by side: which
// tasks exist, who has claimed each, and what has been found so far. Without
// it a sub-agent only hands back a final report, so two of them can do the same
// work or miss what the other just learned. One instance per session, owned
// by AgentSession.teamBoard — see serialize()/restore() for how it survives
// a persist()/resume() round trip.

const MAX_TEXT = 2_000;
const MAX_TASKS = 200;
const MAX_ENTRIES = 200;

export interface BoardTask {
  id: number;
  title: string;
  status: "open" | "claimed" | "done";
  owner?: string;
}

export interface Entry {
  seq: number;
  author: string;
  text: string;
}

/** What serialize()/restore() carry across a session persist/resume — see AgentSession.teamBoard. */
export interface TeamBoardState {
  tasks: BoardTask[];
  entries: Entry[];
  seq: number;
}

export interface BoardOutcome {
  ok: boolean;
  message: string;
}

const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);
const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export class TeamBoard {
  private readonly tasks: BoardTask[] = [];
  private entries: Entry[] = [];
  private seq = 0;
  /** The last entry each agent has been shown. */
  private readonly seen = new Map<string, number>();

  private log(author: string, text: string): void {
    this.entries.push({ seq: ++this.seq, author, text: clip(text) });
    if (this.entries.length > MAX_ENTRIES) this.entries = this.entries.slice(-MAX_ENTRIES);
  }

  private create(title: string): BoardTask | undefined {
    if (this.tasks.length >= MAX_TASKS) return undefined;
    const task: BoardTask = { id: this.tasks.length + 1, title: clip(title.trim()), status: "open" };
    this.tasks.push(task);
    return task;
  }

  add(author: string, title: string): BoardOutcome {
    const existing = this.tasks.find((t) => t.status !== "done" && sameTitle(t.title, title));
    if (existing) return { ok: false, message: `Task ${existing.id} already says that.` };
    const task = this.create(title);
    if (!task) return { ok: false, message: "The board is full." };
    this.log(author, `added task ${task.id}: ${task.title}`);
    return { ok: true, message: `Added task ${task.id}.` };
  }

  /** Takes an open task, by id or by title (creating it if new). Refused when someone else has it or it is done. */
  claim(author: string, which: { id?: number; title?: string }): BoardOutcome {
    const named = which.id === undefined ? this.tasks.find((t) => sameTitle(t.title, which.title ?? "")) : this.tasks[which.id - 1];
    if (!named && which.id !== undefined) return { ok: false, message: `There is no task ${which.id}.` };
    const task = named ?? this.create(which.title!);
    if (!task) return { ok: false, message: "The board is full." };
    if (task.status === "done") return { ok: false, message: `Task ${task.id} is already done. Pick another.` };
    if (task.status === "claimed" && task.owner !== author) return { ok: false, message: `${task.owner} has task ${task.id}. Pick another.` };
    if (task.status === "open") this.log(author, `claimed task ${task.id}: ${task.title}`);
    task.status = "claimed";
    task.owner = author;
    return { ok: true, message: `Task ${task.id} is yours.` };
  }

  done(author: string, id: number, result: string): BoardOutcome {
    const task = this.tasks[id - 1];
    if (!task) return { ok: false, message: `There is no task ${id}.` };
    if (task.status !== "claimed" || task.owner !== author) return { ok: false, message: `Task ${id} isn't yours: claim it first.` };
    task.status = "done";
    this.log(author, `finished task ${id}: ${result || task.title}`);
    return { ok: true, message: `Task ${id} is done.` };
  }

  note(author: string, text: string): BoardOutcome {
    this.log(author, `note: ${text}`);
    return { ok: true, message: "Noted." };
  }

  /** Frees what an agent claimed and didn't finish, so that another can take it. */
  release(author: string): void {
    for (const task of this.tasks) {
      if (task.status !== "claimed" || task.owner !== author) continue;
      task.status = "open";
      task.owner = undefined;
      this.log(author, `stopped without finishing task ${task.id}, which is open again`);
    }
  }

  isEmpty(): boolean {
    return this.tasks.length === 0 && this.entries.length === 0;
  }

  /** What others wrote since this agent last looked. */
  news(author: string): string[] {
    const since = this.seen.get(author) ?? 0;
    this.seen.set(author, this.seq);
    return this.entries.filter((e) => e.seq > since && e.author !== author).map((e) => `${e.author} ${e.text}`);
  }

  /** The tasks and everything logged, marking it all as seen by `author`. */
  view(author: string): string {
    this.seen.set(author, this.seq);
    const tasks = this.tasks.map((t) => `${t.id}. [${t.status}${t.owner ? ` by ${t.owner}` : ""}] ${t.title}`);
    const log = this.entries.map((e) => `${e.author} ${e.text}`);
    return [`Tasks:\n${tasks.join("\n") || "(none)"}`, `Log:\n${log.join("\n") || "(empty)"}`].join("\n\n");
  }

  serialize(): TeamBoardState {
    return { tasks: this.tasks, entries: this.entries, seq: this.seq };
  }

  /**
   * Restores a previously-serialized board's tasks/entries. Doesn't restore
   * `seen` (what each agent has already been shown) — sub-agents are
   * ephemeral per run (labels like "first#1" never survive a resume anyway),
   * so there's no one left to restore it for; the lead simply sees the
   * whole log as news again on its next `news()` call, same as a brand new
   * agent joining an existing board.
   */
  restore(state: TeamBoardState): void {
    this.tasks.length = 0;
    this.tasks.push(...state.tasks);
    this.entries = state.entries;
    this.seq = state.seq;
  }
}
