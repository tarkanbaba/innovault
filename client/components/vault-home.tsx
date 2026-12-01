"use client";

import { useEffect, useState } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { api, levelNames, type Vault } from "../lib/api";
import { AdminTitle } from "./admin-ui";
import { Empty, Icon } from "./ui";
import { VaultMenu } from "./vault-menu";
import { EntryList } from "./entries";
import { matchesSearch, useFavorites, useListPreferences } from "./preferences";
import type { Entry } from "../lib/vault";
import { RecordSkeleton } from "./record-skeleton";
import { notify } from "./notifications";
import { messageOf } from "../lib/api";

export function VaultHome({ vaults, entries, loading, canCreate, superadmin, onOpen }: {
  vaults: Vault[]; entries: Entry[]; loading: boolean; canCreate: boolean; superadmin: boolean; onOpen: (entry: Entry) => void;
}) {
  const [{ query }, update] = useListPreferences("home");
  const favorites = useFavorites();
  const [personal, setPersonal] = useState<Entry[]>([]);
  const personalIds = favorites?.favorites.personal.join(",") ?? "";
  useEffect(() => {
    if (!personalIds) return;
    const controller = new AbortController();
    api<Entry[]>("/personal/entries", { signal: controller.signal }).then(value => { if (!controller.signal.aborted) setPersonal(value); }).catch(error => { if (!controller.signal.aborted) notify(messageOf(error), "error"); });
    return () => controller.abort();
  }, [personalIds]);
  const matches = vaults.filter(vault => matchesSearch(query, `${vault.name} ${vault.description}`));
  const vaultNames = Object.fromEntries(vaults.map(vault => [vault.id, vault.name]));
  const records = entries.filter(entry => !entry.archived && matchesSearch(query, `${entry.title} ${entry.username ?? ""} ${entry.kind} ${entry.environment} ${entry.tags.join(" ")} ${vaultNames[entry.vault] ?? ""}`));
  const starred = [...entries.filter(entry => favorites?.favorites.shared.includes(entry.id)), ...personal.filter(entry => favorites?.favorites.personal.includes(entry.id))].filter(entry => !entry.archived);
  const open = onOpen;
  return <section className="screen admin-screen">
    <AdminTitle icon="lock" title="Kasalar" description="Bilgilerine güvenle ulaş. Başlamak için bir kasa seç."
      action={canCreate && <Link className="button primary" href="/yonetim/kasalar/yeni"><Icon name="plus" size={16} />Kasa oluştur</Link>} />
    <div className="collection-toolbar"><label className="search-field"><Icon name="search" /><input type="search" aria-label="Kasalar ve kayıtlarda ara" placeholder="Tüm kasalarda kayıt, kullanıcı adı veya etiket ara…" value={query} onChange={event => update({ query: event.target.value })} /></label><span className="collection-count">{matches.length} kasa{query.trim() && ` · ${records.length} kayıt`}</span></div>
    {!query.trim() && starred.length > 0 && <EntryList embedded scope="home-favorites" entries={starred} title="Favorilerin" description="Sık kullandığın kayıtlar, tek yerde." vaultNames={vaultNames} onOpen={open} />}
    {query.trim() && records.length > 0 && <EntryList embedded scope="home-results" entries={records} title="Eşleşen kayıtlar" description="Erişebildiğin kasalardaki kayıtlar." vaultNames={vaultNames} onOpen={open} />}
    {(query.trim() || starred.length > 0) && <h2 className="home-section-heading">Kasalar</h2>}
    {loading ? <RecordSkeleton /> : matches.length ? <div className="vault-grid">
      {matches.map(vault => <article className="card vault-card" key={vault.id}>
        <Link href={`/kasalar/${vault.id}`} className="vault-card-link"><span className="vault-card-top"><span className="tile"><Icon name={vault.icon} size={23} /></span>{vault.level !== "MANAGE" && <Icon name="chevron" size={18} />}</span>
          <h2>{vault.name}</h2><p>{vault.description || "Kasa kayıtlarını görüntüle."}</p><small className="vault-card-access"><span />{superadmin ? "Süperadmin erişimi" : levelNames[vault.level]}</small></Link>
        {vault.level === "MANAGE" && <VaultMenu vault={vault} superadmin={superadmin} />}
      </article>)}
    </div> : <Empty icon="lock" title={vaults.length ? "Kasa bulunamadı" : "Henüz erişebildiğin kasa yok"}>
      {vaults.length ? "Arama kelimesini değiştir." : canCreate ? "İlk kasayı oluşturabilir veya kullanıcıları yönetim ekranından ekleyebilirsin." : "Kasa yöneticisi erişim atadığında kasalar burada görünür."}
    </Empty>}
  </section>;
}
