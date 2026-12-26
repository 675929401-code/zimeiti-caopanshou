"use client";

import { useId, useState } from "react";
import Image from "next/image";
import { ChevronDown, Send, Sparkles } from "lucide-react";
import invitationPoster from "./invitation-poster.webp";
import styles from "./invitation-envelope.module.css";

export function InvitationEnvelope() {
  const letterId = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className={styles.art} data-open={open}>
      <div className={styles.photograph}>
        <div className={styles.scene}>
          <Image src={invitationPoster} alt="" fill sizes="(max-width: 760px) 100vw, 56vw" />
          <div className={styles.envelopeOpening}>
            <div id={letterId} className={styles.letter} aria-hidden={!open}>
              <div className={styles.inscription}>
                <span className={styles.seal} aria-hidden="true">文</span>
                <span className={styles.salutation}>致创作伙伴</span>
                <span className={styles.wish}>下一部作品，<span>想和你一起完成。</span></span>
              </div>
            </div>
          </div>
        </div>
        <span className={styles.tape} aria-hidden="true" />
        <Sparkles strokeWidth={1.35} className={styles.sparkles} aria-hidden="true" />
      </div>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={letterId}
        onClick={() => setOpen(current => !current)}
      >
        {open ? <ChevronDown aria-hidden="true" /> : <Send aria-hidden="true" />}
        {open ? "收起邀请函" : "打开邀请函"}
      </button>
    </div>
  );
}
