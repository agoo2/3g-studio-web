// The only remote writes in the app. The API checks the signed-in user and
// GitHub enforces repository permissions and a matching file revision.
const api = "https://api.github.com";
const repo = "/repos/agoo2/3g-studio-web";
const paths = new Set(["vibration.json", "insertion-loss.json"]);
const endpoint = (filename) => {
  if (!paths.has(filename)) throw Error("등록되지 않은 형식입니다.");
  return repo + "/contents/presets/" + filename;
};
async function request(path, token, body) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(api + path, {
    method: body ? "PUT" : "GET",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000),
  });
  if ([409, 422].includes(response.status))
    throw Error(
      "다른 변경이 있거나 저장 설정이 올바르지 않습니다. 다시 형식을 선택하세요.",
    );
  if (response.status === 401)
    throw Error("토큰이 올바르지 않거나 만료되었습니다.");
  if (response.status === 403)
    throw Error("GitHub의 요청 한도 또는 Contents 쓰기 권한을 확인하세요.");
  if (!response.ok)
    throw Error(
      "GitHub 요청 실패 (" + response.status + "). 저장소와 권한을 확인하세요.",
    );
  return response.json();
}

export async function currentPreset(file) {
  const r = await request(endpoint(file) + "?ref=main");
  if (r.type !== "file" || !r.sha || !r.content || r.size > 1024 * 1024)
    throw Error("기존 형식을 확인할 수 없습니다.");
  const bytes = Uint8Array.from(atob(r.content), (c) => c.charCodeAt(0));
  return { sha: r.sha, text: new TextDecoder().decode(bytes) };
}
export async function replacePreset(file, sha, text, token) {
  const path = endpoint(file);
  if (!sha || !token.startsWith("github_pat_"))
    throw Error("이 저장소에 한정된 Fine-grained token을 입력하세요.");
  const me = await request("/user", token);
  if (me.id !== 285366147 || me.login !== "agoo2")
    throw Error("저장소 소유자 agoo2만 형식을 변경할 수 있습니다.");
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 1024 * 1024) throw Error("형식 파일이 너무 큽니다.");
  let encoded = "";
  for (const byte of bytes) encoded += String.fromCharCode(byte);
  const r = await request(path, token, {
    branch: "main",
    message: "Update shared chart preset " + file,
    content: btoa(encoded),
    sha,
  });
  if (!r.content?.sha)
    throw Error("저장 결과를 확인하지 못했습니다. GitHub에서 확인하세요.");
}
