import { WhiteLabelSignupLink } from "./white-label-signup-link";
import type { CSSProperties } from "react";
import type { PlatformBrandAssetPurpose } from "@/lib/branding/contracts";
import { WHITE_LABEL_FONTS, whiteLabelButtonInk, type WhiteLabelAppearance } from "@/lib/white-label-appearance";
import "./white-label-public-site.css";

export type WhiteLabelSiteContent = {
  name: string;
  shortName: string;
  slogan: string;
  description: string;
  contact: { name: string; wechat: string; phone: string; email: string };
  appearance: WhiteLabelAppearance;
  images?: Partial<Record<PlatformBrandAssetPurpose, string>>;
};

export function WhiteLabelPublicSite({ content, preview = false, registrationUrl }: { content: WhiteLabelSiteContent; preview?: boolean; registrationUrl?: string }) {
  const { appearance, contact, images } = content;
  const name = content.name || "品牌名称";
  const contactAvailable = Boolean(contact.name || contact.wechat || contact.phone || contact.email ||
    images?.contact_wechat_qr_primary || images?.contact_wechat_qr_secondary);
  const style = {
    "--wl-primary": appearance.primary,
    "--wl-accent": appearance.accent,
    "--wl-on-primary": whiteLabelButtonInk(appearance.primary),
    "--wl-heading-font": WHITE_LABEL_FONTS[appearance.font].stack,
  } as CSSProperties;
  const Heading = preview ? "h3" : "h1";
  const Container = preview ? "div" : "main";

  return <Container className="wl-public-site" data-layout={appearance.layout} data-white-label-preview={preview || undefined} style={style}>
    <header className="wl-public-header">
      <div className="wl-public-wordmark">
        {images?.logo_square && <img src={images.logo_square} alt="" width={40} height={40} />}
        <span>{content.shortName || name}</span>
      </div>
      {contactAvailable && !preview && <a href="#contact">联系团队</a>}
    </header>
    <section className="wl-public-hero">
      <div className="wl-public-intro">
        {appearance.companyName && <p className="wl-public-organization">{appearance.companyName}</p>}
        <Heading className="wl-public-title">{name}</Heading>
        {content.slogan && <p className="wl-public-slogan">{content.slogan}</p>}
        {appearance.welcomeMessage && <p className="wl-public-welcome">{appearance.welcomeMessage}</p>}
        {content.description && <p className="wl-public-description">{content.description}</p>}
        {registrationUrl && !preview && <WhiteLabelSignupLink url={registrationUrl}/>}
        {contactAvailable && (preview
          ? <span className="wl-public-cta">查看联系方式</span>
          : <a className="wl-public-cta" href="#contact">查看联系方式</a>)}
      </div>
      {images?.login_background && <img className="wl-public-cover" src={images.login_background} alt="" />}
    </section>
    {contactAvailable && <section className="wl-public-contact" id={preview ? undefined : "contact"}>
      <div>
        <h2>{contact.name || "联系团队"}</h2>
        <dl>
          {contact.wechat && <div><dt>微信</dt><dd>{contact.wechat}</dd></div>}
          {contact.phone && <div><dt>电话</dt><dd>{preview ? contact.phone : <a href={"tel:" + contact.phone}>{contact.phone}</a>}</dd></div>}
          {contact.email && <div><dt>邮箱</dt><dd>{preview ? contact.email : <a href={"mailto:" + contact.email}>{contact.email}</a>}</dd></div>}
        </dl>
      </div>
      <div className="wl-public-qr">
        {images?.contact_wechat_qr_primary && <figure><img src={images.contact_wechat_qr_primary} alt="微信联系二维码" /><figcaption>微信联系</figcaption></figure>}
        {images?.contact_wechat_qr_secondary && <figure><img src={images.contact_wechat_qr_secondary} alt="备用微信二维码" /><figcaption>备用联系</figcaption></figure>}
      </div>
    </section>}
    {(appearance.companyName || appearance.publicName) && <footer className="wl-public-footer">
      {appearance.companyName && <span>{appearance.companyName}</span>}
      {appearance.publicName && <span>{appearance.publicName}</span>}
    </footer>}
  </Container>;
}
