import Link from "next/link";
import { logoutAction } from "@/app/actions";

export default function Header() {
  return (
    <header className="top">
      <Link href="/" className="logo">✦ Контент агенті</Link>
      <form action={logoutAction}>
        <button className="ghost" type="submit">Шығу</button>
      </form>
    </header>
  );
}
