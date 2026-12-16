import Link from "next/link";
import { logoutAction } from "@/app/actions";
import NavLinks from "./NavLinks";

export default function Header() {
  return (
    <header className="top">
      <Link href="/" className="logo">✦ ИИ-кеңсе</Link>
      <NavLinks />
      <form action={logoutAction}>
        <button className="ghost" type="submit">Шығу</button>
      </form>
    </header>
  );
}
