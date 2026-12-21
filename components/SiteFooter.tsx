import Link from "next/link";
import { SITE_NAME } from "@/lib/site";

/**
 * Site footer — rendered on every page (public and authenticated).
 * The two legal pages must be reachable without login (Meta App Review
 * checks for them), so the footer links are plain public routes.
 */
export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <span className="site-footer-brand">{SITE_NAME}</span>
        <nav className="site-footer-links" aria-label="Legal">
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/data-deletion">Data Deletion</Link>
        </nav>
        <span className="site-footer-note muted">
          Connected to Instagram through Meta&rsquo;s official API.
        </span>
      </div>
    </footer>
  );
}
