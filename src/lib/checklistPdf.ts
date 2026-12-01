import { resolveStorageUrl } from "@/lib/storageAccess";

export interface ChecklistPdfData {
  frota: string;
  operador: string;
  ogsNumber: string;
  clientName: string;
  local?: string;
  usuarioNome: string;
  data: string;
  submittedAt: string;
  totalItems: number;
  okCount: number;
  naoOkCount: number;
  naCount: number;
  entries: { itemName: string; status: "ok" | "nao_ok" | "na"; observation: string | null; photoUrl: string | null }[];
}

const fmtDate = (d: string) => { if (!d) return ""; const [y, m, day] = d.split("-"); return `${day}/${m}/${y}`; };

export async function gerarChecklistPdf(report: ChecklistPdfData) {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageW = 210;

    // Header
    doc.setFillColor(30, 64, 175);
    doc.rect(0, 0, pageW, 28, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("CHECKLIST PRÉ-OPERAÇÃO", pageW / 2, 11, { align: "center" });
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`Frota: ${report.frota}  |  Data: ${fmtDate(report.data)}  |  Operador: ${report.operador}  |  Preenchido por: ${report.usuarioNome}`, pageW / 2, 17, { align: "center" });
    const ogsLine = report.ogsNumber ? `OGS: ${report.ogsNumber}${report.clientName ? "  |  Cliente: " + report.clientName : ""}  |  ` : "";
    doc.text(`${ogsLine}Enviado em: ${new Date(report.submittedAt).toLocaleString("pt-BR")}`, pageW / 2, 23, { align: "center" });

    // Resumo
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text("RESUMO", 14, 36);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    if (report.ogsNumber) {
      doc.text(`OGS: ${report.ogsNumber}${report.clientName ? "  —  " + report.clientName : ""}`, 14, 40);
    }
    if (report.local) doc.text(`Local: ${report.local}`, 14, report.ogsNumber ? 45 : 40);
    doc.text(`Total de itens: ${report.totalItems}`, 14, report.ogsNumber ? 50 : 46);
    doc.setTextColor(34, 197, 94);
    doc.text(`Conformes: ${report.okCount}`, 60, 43);
    doc.setTextColor(239, 68, 68);
    doc.text(`Não conformes: ${report.naoOkCount}`, 100, 43);
    doc.setTextColor(100, 116, 139);
    doc.text(`N/A: ${report.naCount}`, 155, 43);
    doc.setTextColor(0, 0, 0);

    // Tabela de itens
    const tableRows = report.entries.map(e => [
      e.itemName,
      e.status === "ok" ? "CONFORME" : e.status === "nao_ok" ? "NÃO CONFORME" : "N/A",
      e.observation || "—",
    ]);

    autoTable(doc, {
      startY: 54,
      head: [["Item de Verificação", "Status", "Observação"]],
      body: tableRows,
      headStyles: { fillColor: [30, 64, 175], fontSize: 8, fontStyle: "bold" },
      bodyStyles: { fontSize: 8 },
      columnStyles: { 0: { cellWidth: 70 }, 1: { cellWidth: 35 }, 2: { cellWidth: 75 } },
      didParseCell: (data: any) => {
        if (data.section === "body" && data.column.index === 1) {
          if (data.cell.text[0] === "NÃO CONFORME") data.cell.styles.textColor = [239, 68, 68];
          if (data.cell.text[0] === "CONFORME") data.cell.styles.textColor = [34, 197, 94];
        }
      },
    });

    // Fotos das não conformidades
    const naoOks = report.entries.filter(e => e.status === "nao_ok" && e.photoUrl);
    if (naoOks.length > 0) {
      doc.addPage();
      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("REGISTROS FOTOGRÁFICOS — NÃO CONFORMIDADES", 14, 16);
      let yPos = 25;
      for (const entry of naoOks) {
        if (yPos > 240) { doc.addPage(); yPos = 20; }
        doc.setFontSize(8);
        doc.setFont("helvetica", "bold");
        doc.text(`• ${entry.itemName}`, 14, yPos);
        if (entry.observation) {
          doc.setFont("helvetica", "normal");
          doc.text(`  ${entry.observation}`, 14, yPos + 5);
        }
        if (entry.photoUrl) {
          try {
            const resp = await fetch(await resolveStorageUrl(entry.photoUrl));
            const blob = await resp.blob();
            const base64 = await new Promise<string>((res) => {
              const reader = new FileReader();
              reader.onload = () => res(reader.result as string);
              reader.readAsDataURL(blob);
            });
            doc.addImage(base64, "JPEG", 14, yPos + 10, 80, 60);
            yPos += 80;
          } catch {
            yPos += 15;
          }
        } else {
          yPos += 15;
        }
      }
    }

    // Rodapé
    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(7);
      doc.setTextColor(150, 150, 150);
      doc.text(`Workflux — ${new Date().toLocaleDateString("pt-BR")} — Pág. ${i}/${totalPages}`, pageW / 2, 290, { align: "center" });
    }

    doc.save(`checklist_${report.frota}_${report.data}.pdf`);
}
