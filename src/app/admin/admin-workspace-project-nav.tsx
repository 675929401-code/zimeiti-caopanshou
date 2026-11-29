"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  WORKSPACE_PROJECT_GROUPS,
  WORKSPACE_PROJECT_NAVIGATION,
  type WorkspaceProjectGroup,
  type WorkspaceProjectId,
} from "@/lib/workspace-project-navigation";
import styles from "./admin-layout.module.css";

type Props = {
  project?: WorkspaceProjectId;
  visibleProjects: ReadonlySet<WorkspaceProjectId>;
  onSelect: (project: WorkspaceProjectId) => void;
};

function groupedProjects(visibleProjects: ReadonlySet<WorkspaceProjectId>) {
  return WORKSPACE_PROJECT_GROUPS.map((group) => ({
    group,
    items: WORKSPACE_PROJECT_NAVIGATION.filter((item) => item.group === group && visibleProjects.has(item.id)),
  })).filter(({ items }) => items.length > 0);
}

export function AdminWorkspaceProjectNav({ project, visibleProjects, onSelect }: Props) {
  const groups = groupedProjects(visibleProjects);
  const currentGroup = groups.find(({ items }) => items.some((item) => item.id === project))?.group;
  const [disclosure, setDisclosure] = useState<{ project?: WorkspaceProjectId; group: WorkspaceProjectGroup | null }>();
  const expandedGroup = disclosure && disclosure.project === project ? disclosure.group : currentGroup ?? groups[0]?.group;

  return (
    <div className={styles.workspaceBranch} data-testid="admin-workspace-project-navigation">
      {groups.map(({ group, items }) => {
        const listId = `admin-workspace-group-${items[0].id}`;
        const expanded = expandedGroup === group;
        return (
          <div key={group} className={styles.workspaceGroup}>
            <button type="button" className={styles.groupToggle} aria-controls={listId}
              aria-expanded={expanded} data-current={group === currentGroup}
              onClick={() => setDisclosure({ project, group: expanded ? null : group })}
            >
              <span>{group}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            <ul id={listId} className={styles.projectItems} hidden={!expanded}>
              {items.map((item) => (
                <li key={item.id}>
                  <button type="button" className={styles.secondary} title={item.description}
                    data-testid={`admin-workspace-project-${item.id}`}
                    aria-current={project === item.id ? "page" : undefined}
                    onClick={() => onSelect(item.id)}
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function AdminWorkspaceProjectSelect({ project, visibleProjects, onSelect }: Props) {
  return (
    <label className={styles.projectSelect}>
      工作台项目
      <select value={project} onChange={(event) => onSelect(event.target.value as WorkspaceProjectId)}>
        {groupedProjects(visibleProjects).map(({ group, items }) => (
          <optgroup key={group} label={group}>
            {items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
