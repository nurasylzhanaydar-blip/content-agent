import Header from "@/components/Header";
import { BrandForm } from "@/components/forms";
import { requireAuth } from "@/lib/auth";

export default async function NewBrandPage() {
  await requireAuth();
  return (
    <>
      <Header />
      <main style={{ maxWidth: 720 }}>
        <h1>Жаңа бренд</h1>
        <div className="card">
          <BrandForm />
        </div>
      </main>
    </>
  );
}
