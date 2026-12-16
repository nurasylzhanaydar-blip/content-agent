import { updatePostAction } from "@/app/actions";
import { fullText } from "@/lib/autopilot";
import type { Post } from "@/lib/db";
import { PLATFORM_NAMES } from "@/lib/ai";
import { CopyButton } from "./forms";

const STATUS: Record<Post["status"], string> = {
  draft: "Тексеруді күтуде",
  approved: "Бекітілді",
  published: "Жарияланды",
  rejected: "Қабылданбады",
  failed: "Қате",
};

export default function PostCard({ post, brandName }: { post: Post; brandName?: string }) {
  const editable = post.status !== "published";
  return (
    <div className={`post ${post.image_path || post.video_file ? "has-image" : ""}`}>
      {post.video_file && (
        <video src={`/api/files/video/${encodeURIComponent(post.video_file)}`} controls style={{ width: 200, borderRadius: 10, background: "#000" }} />
      )}
      {post.image_path && (
        // eslint-disable-next-line @next/next/no-img-element
        <a href={`/api/images/${post.image_path}`} target="_blank">
          <img src={`/api/images/${post.image_path}`} alt={post.topic} />
        </a>
      )}
      <form action={updatePostAction}>
        <input type="hidden" name="post_id" value={post.id} />
        <div className="row" style={{ marginBottom: 6 }}>
          <span className={`badge ${post.status}`}>{STATUS[post.status]}</span>
          <strong>{PLATFORM_NAMES[post.platform] ?? post.platform}</strong>
          {brandName && <span className="muted">· {brandName}</span>}
          <span className="muted">· {post.topic}</span>
          {post.source === "autopilot" && <span className="muted">· 🌙 автопилот</span>}
        </div>
        <textarea name="text" defaultValue={post.text} readOnly={!editable} />
        <label>Хэштегтер</label>
        <input type="text" name="hashtags" defaultValue={post.hashtags} readOnly={!editable} />
        {editable && (
          <>
            <label>Жариялау уақыты{post.platform === "telegram" ? " (бекітілсе, Telegram-ға өзі жарияланады)" : ""}</label>
            <input
              type="datetime-local"
              name="scheduled_at"
              defaultValue={post.scheduled_at?.replace(" ", "T") ?? ""}
            />
          </>
        )}
        {post.error && <p className="msg-err">{post.error}</p>}
        {!post.image_path && post.image_prompt && (
          <p className="muted">Сурет идеясы: {post.image_prompt}</p>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          {editable && post.status !== "approved" && (
            <button type="submit" name="intent" value="approve">✓ Бекіту</button>
          )}
          {editable && (
            <button type="submit" name="intent" value="save" className="ghost">Сақтау</button>
          )}
          {post.status === "approved" && (
            <button type="submit" name="intent" value="draft" className="ghost">Бекітуді алу</button>
          )}
          {editable && post.platform === "telegram" && (
            <button type="submit" name="intent" value="publish_now" className="ghost">Қазір жариялау</button>
          )}
          {editable && (
            <button type="submit" name="intent" value="image" className="ghost">
              {post.image_path ? "Жаңа сурет" : "Сурет жасау"}
            </button>
          )}
          <CopyButton text={fullText(post)} />
          {post.status === "draft" && (
            <button type="submit" name="intent" value="reject" className="danger">Қабылдамау</button>
          )}
          <button type="submit" name="intent" value="delete" className="danger">Жою</button>
        </div>
        {post.published_at && <p className="muted">Жарияланды: {post.published_at} UTC</p>}
      </form>
    </div>
  );
}
