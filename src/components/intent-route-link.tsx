'use client';

import Link from 'next/link';
import {useState, type ComponentProps} from 'react';

type IntentRouteLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'prefetch'> & {href: string};

export function IntentRouteLink({href, onPointerEnter, onFocus, ...props}: IntentRouteLinkProps) {
  const [intentHref, setIntentHref] = useState<string | null>(null);

  return (
    <Link
      {...props}
      href={href}
      prefetch={intentHref === href ? null : false}
      onPointerEnter={event => {
        setIntentHref(href);
        onPointerEnter?.(event);
      }}
      onFocus={event => {
        setIntentHref(href);
        onFocus?.(event);
      }}
    />
  );
}
