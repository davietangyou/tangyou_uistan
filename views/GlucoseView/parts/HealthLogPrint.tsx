import { createPortal } from "react-dom";
import { slotLabelFor } from "../data/constants";
import { useViewActive } from "../../../components/shell/viewPane";
import { syncEngine } from "../../../services/syncEngine";
import { isFrontendSyncEnabled } from "../../../services/syncFeatureFlag";

function fmtDmy(iso: string) {
    const parts = iso.split("-");
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso.replaceAll("-", "/");
}

export function HealthLogPrint({ groups, start, end, symptomFilter }) {
    const active = useViewActive();
    const entries = groups.flatMap((group) => group.items);
    if (!active) return null;
    return createPortal(
        <article className="health-log-print">
            <h1>糖友導航 · 健康紀錄</h1>
            <p>
                日期範圍：{fmtDmy(start)} – {fmtDmy(end)}（包括起止日期）
            </p>
            {symptomFilter && <p>症狀篩選：{symptomFilter}</p>}
            <p>
                共 {entries.length} 筆紀錄 · 血糖單位 mmol/L · 糖化 HbA1c 單位 %
                {isFrontendSyncEnabled() && (() => {
                    const st = syncEngine.getStatus();
                    if (st.activeUserId && st.lastSyncAt) {
                        const d = new Date(st.lastSyncAt);
                        const pad = (n: number) => String(n).padStart(2, '0');
                        return ` · 資料更新至 ${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
                    }
                    return ' · 本機離線紀錄';
                })()}
            </p>
            <table>
                <caption>所選日期範圍內的全部紀錄（日期由近至遠）</caption>
                <thead>
                    <tr>
                        <th scope="col">日期</th>
                        <th scope="col">時間</th>
                        <th scope="col">紀錄</th>
                        <th scope="col">數值</th>
                        <th scope="col">症狀及備註</th>
                    </tr>
                </thead>
                <tbody>
                    {entries.map((record) => {
                        const hba1c = record.kind === "hba1c";
                        const notes = hba1c
                            ? []
                            : [
                                  ...record.symptoms,
                                  record.dietNote ? `飲食：${record.dietNote}` : "",
                                  record.exerciseNote ? `運動：${record.exerciseNote}` : "",
                              ].filter(Boolean);
                        return (
                            <tr key={record.id}>
                                <td>{fmtDmy(record.date)}</td>
                                <td>{record.time || "時間未記錄"}</td>
                                <td>
                                    {hba1c ? (
                                        "糖化 HbA1c"
                                    ) : record.value > 0 ? (
                                        <>
                                            血糖
                                            <br />
                                            {slotLabelFor(record.timeType, record.mealTag)}
                                        </>
                                    ) : (
                                        "症狀紀錄"
                                    )}
                                </td>
                                <td>
                                    {hba1c ? (
                                        `${record.value} %`
                                    ) : record.value > 0 ? (
                                        <>
                                            {record.value.toFixed(1)}
                                            <br />
                                            mmol/L
                                        </>
                                    ) : (
                                        "未有血糖讀數"
                                    )}
                                </td>
                                <td>{notes.join("；") || "—"}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            {entries.length === 0 && <p>所選日期範圍內未有{symptomFilter ? "符合篩選的" : ""}紀錄。</p>}
        </article>,
        document.body,
    );
}
