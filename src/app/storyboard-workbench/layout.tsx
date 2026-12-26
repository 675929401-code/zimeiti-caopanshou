import { Suspense, type ReactNode } from "react";
import { StoryboardWorkbenchRouteHost } from "@/components/storyboard-workbench-route-host";
import StoryboardWorkbenchLoading from "./loading";
import "./storyboard-workbench.css";
import "./storyboard-history-page.css";
import "./storyboard-segment-cards.css";
import "./storyboard-inspector.css";
export default function StoryboardWorkbenchLayout({ children }: { children: ReactNode }) {
  return <><Suspense fallback={<StoryboardWorkbenchLoading />}><StoryboardWorkbenchRouteHost /></Suspense>{children}</>;
}
