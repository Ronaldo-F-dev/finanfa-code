import type { TeamBoardState, TeamBoardTask } from "../hooks/useAgentSocket";
import { useLanguage } from "../i18n/LanguageContext";
import { Icon } from "./Icon";

const COLUMNS: { status: TeamBoardTask["status"]; labelKey: string }[] = [
  { status: "open", labelKey: "teamBoard.open" },
  { status: "claimed", labelKey: "teamBoard.claimed" },
  { status: "done", labelKey: "teamBoard.done" },
];

/**
 * A real visual board for the team_board tool's shared state — see
 * TodoPanel's own doc comment for the same reasoning: purely a live mirror
 * of session.teamBoard (see AgentSession/TeamBoard), no edit controls of
 * its own. Unlike todos, this one also has a log: entries other than task
 * status changes (team_board's `note` action) have nowhere else to show,
 * so they're listed underneath the columns, most recent first.
 */
export function TeamBoardPanel({ board, onClose }: { board: TeamBoardState; onClose: () => void }) {
  const { t } = useLanguage();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal panel-modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-header">
          <span className="panel-header-icon">
            <Icon name="teamBoard" size={20} />
          </span>
          <span className="panel-header-title">{t("teamBoard.title")}</span>
          <button className="panel-header-close" onClick={onClose} aria-label={t("settings.close")}>
            ×
          </button>
        </div>

        {board.tasks.length === 0 ? (
          <div className="sidebar-empty">{t("teamBoard.empty")}</div>
        ) : (
          <div className="todo-board">
            {COLUMNS.map((col) => {
              const items = board.tasks.filter((task) => task.status === col.status);
              return (
                <div className="todo-column" key={col.status}>
                  <div className="todo-column-header">
                    <span>{t(col.labelKey)}</span>
                    <span className="todo-column-count">{items.length}</span>
                  </div>
                  <div className="todo-column-body">
                    {items.map((task) => (
                      <div className="todo-card" key={task.id}>
                        {task.title}
                        {task.owner && <div className="team-board-owner">{task.owner}</div>}
                      </div>
                    ))}
                    {items.length === 0 && <div className="todo-column-empty">-</div>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {board.entries.length > 0 && (
          <div className="team-board-log">
            <div className="team-board-log-title">{t("teamBoard.log")}</div>
            {[...board.entries]
              .reverse()
              .map((entry) => (
                <div className="team-board-log-entry" key={entry.seq}>
                  <span className="team-board-log-author">{entry.author}</span> {entry.text}
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
