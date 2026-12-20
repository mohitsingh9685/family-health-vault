import { ArrowLeft, HeartPulse } from "lucide-react";
import { VaultArt } from "../vault-art";

export default function SignInLayout({ children }: { children: React.ReactNode }) {
  const familyApp = process.env.APP_URL ||
    (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined);
  return (
    <div className="portal">
      <div className="workspace">
        <header>
          <span className="brand"><HeartPulse size={25} aria-hidden /></span>
          Family Health Vault
        </header>
        <main>{children}</main>
        <footer>
          {familyApp && (
            <a href={familyApp}><ArrowLeft size={17} aria-hidden /> Back to family app</a>
          )}
        </footer>
      </div>
      <VaultArt />
    </div>
  );
}
