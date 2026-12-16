import { notFound } from "next/navigation";
import Header from "@/components/Header";
import PostCard from "@/components/PostCard";
import { AutopilotNowButton, BrandForm, GenerateForm, PlanForm } from "@/components/forms";
import { deleteBrandAction } from "@/app/actions";
import { requireAuth } from "@/lib/auth";
import { getBrand, getLatestPlan, getPosts } from "@/lib/db";
import { PLATFORM_NAMES, type PlanItem } from "@/lib/ai";

export const dynamic = "force-dynamic";

export default async function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAuth();
  const brand = getBrand(Number((await params).id));
  if (!brand) notFound();
  const posts = getPosts(brand.id);
  const plan = getLatestPlan(brand.id);
  const planItems: PlanItem[] = plan ? JSON.parse(plan.items_json) : [];

  return (
    <>
      <Header />
      <main>
        <h1>{brand.name}</h1>
        <div className="grid">
          <section className="card">
            <h2>✦ Жаңа пост</h2>
            <GenerateForm brand={brand} />
          </section>
          <section className="card">
            <h2>📅 Контент жоспар</h2>
            <PlanForm brand={brand} />
            {brand.autopilot_enabled ? (
              <div style={{ marginTop: 20 }}>
                <AutopilotNowButton brandId={brand.id} />
              </div>
            ) : null}
          </section>
        </div>

        {plan && (
          <section className="card">
            <h2>Соңғы контент жоспар ({plan.period})</h2>
            <table>
              <thead>
                <tr><th>Күн</th><th>Платформа</th><th>Формат</th><th>Тақырып</th><th>Идея</th></tr>
              </thead>
              <tbody>
                {planItems.map((it, i) => (
                  <tr key={i}>
                    <td style={{ whiteSpace: "nowrap" }}>{it.day}</td>
                    <td>{PLATFORM_NAMES[it.platform.toLowerCase()] ?? it.platform}</td>
                    <td>{it.format}</td>
                    <td><strong>{it.topic}</strong></td>
                    <td>{it.idea}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="card">
          <h2>Посттар ({posts.length})</h2>
          {posts.map((p) => <PostCard key={p.id} post={p} />)}
          {posts.length === 0 && <p className="muted">Әзірге пост жоқ. Жоғарыдан алғашқы постты жасаңыз.</p>}
        </section>

        <section className="card">
          <h2>Бренд профилі</h2>
          <BrandForm brand={brand} />
          <form action={deleteBrandAction} style={{ marginTop: 24 }}>
            <input type="hidden" name="brand_id" value={brand.id} />
            <button type="submit" className="danger">Брендті жою</button>
          </form>
        </section>
      </main>
    </>
  );
}
