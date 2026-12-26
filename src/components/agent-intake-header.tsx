import { getSemanticAgentAvatarFallback } from "@/lib/agent-avatar-aliases";
import { resolveAgentAvatarUrl } from "@/lib/utils";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import styles from "./agent-intake.module.css";

interface IntakeHeaderProps {
  agentId?: string;
  agentName: string;
  iconUrl?: string;
  title?: string;
  description?: string;
}

export function AgentIntakeHeader({ agentId, agentName, iconUrl, title, description }: IntakeHeaderProps) {
  return (
    <DialogHeader className={styles.header}>
      <img
        src={resolveAgentAvatarUrl(agentId, agentName, iconUrl)}
        onError={({ currentTarget }) => {
          const fallback = getSemanticAgentAvatarFallback(agentId || agentName, agentName);
          if (currentTarget.getAttribute("src") !== fallback) currentTarget.src = fallback;
          else currentTarget.hidden = true;
        }}
        alt=""
        width={48}
        height={48}
        className={styles.portrait}
      />
      <div className="min-w-0">
        <DialogTitle>{title ?? agentName}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </div>
    </DialogHeader>
  );
}
