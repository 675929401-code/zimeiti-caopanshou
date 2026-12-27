'use client';

import DigitalHumanPage from '@/app/digital-human/page';
import { WorkspaceIdentity } from '@/commerce/components/commerce-agent/workspace-identity';

// A direct link may arrive before the main account has acquired its commerce
// cookie. Delay wallet and audio reads and reset drafts when the owner changes.
export default function CommerceDigitalHumanPage() {
  return (
    <WorkspaceIdentity>
      {(owner) => <DigitalHumanPage key={owner} />}
    </WorkspaceIdentity>
  );
}
