import { Button } from '@/components/ui/button';
import { Download, Upload, FileText } from 'lucide-react';
import Papa from 'papaparse';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toast } from 'sonner';

interface ExportImportButtonsProps {
  data: any[];
  filename: string;
  headers: { label: string; key: string }[];
  onImport?: (data: any[]) => void;
  pdfTitle?: string;
  pdfColumns?: string[];
  pdfHeaders?: { label: string; key: string }[];
  pdfOrientation?: 'portrait' | 'landscape';
  pdfWideTable?: boolean;
  excel?: boolean;
  summary?: { label: string; value: string | number }[];
}

export function ExportImportButtons({ 
  data, 
  filename, 
  headers, 
  onImport,
  pdfTitle,
  pdfColumns,
  pdfHeaders,
  pdfOrientation = 'portrait',
  pdfWideTable = false,
  excel = false,
  summary = [],
}: ExportImportButtonsProps) {
  const getExportValue = (item: any, key: string) => {
    const value = item[key];
    if (value instanceof Date) return value.toLocaleDateString();
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return value?.toString() || '';
  };

  const escapeCsvCell = (value: string | number) => {
    const raw = String(value ?? '');
    const text = /^[\t\r\n]|^\s*[=+@-](?!\d+(?:\.\d+)?$)/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const handleExportCSV = () => {
    const lines: string[] = [];
    if (summary.length) {
      lines.push('Summary,Value');
      summary.forEach(item => lines.push(`${escapeCsvCell(item.label)},${escapeCsvCell(item.value)}`));
      lines.push('');
    }
    lines.push(headers.map(header => escapeCsvCell(header.label)).join(','));
    data.forEach(item => {
      lines.push(headers.map(header => escapeCsvCell(getExportValue(item, header.key))).join(','));
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('CSV exported successfully');
  };
  
  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    Papa.parse(file, {
      header: true,
      complete: (results) => {
        if (onImport) {
          onImport(results.data);
          toast.success(`Imported ${results.data.length} records`);
        }
      },
      error: (error) => {
        toast.error(`Import failed: ${error.message}`);
      }
    });
    e.target.value = '';
  };

  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: pdfOrientation });
    
    doc.setFontSize(16);
    const titleLines = doc.splitTextToSize(pdfTitle || filename, doc.internal.pageSize.getWidth() - 28);
    doc.text(titleLines, 14, 15);
    let startY = 19 + titleLines.length * 6;

    if (summary.length) {
      autoTable(doc, {
        head: [['Summary', 'Value']],
        body: summary.map(item => [item.label, String(item.value)]),
        startY,
        styles: { fontSize: 9 },
        headStyles: { fillColor: [41, 128, 185] }
      });
      startY = (doc as any).lastAutoTable.finalY + 8;
    }
    
    const fields = pdfHeaders || headers;
    const columns = pdfHeaders ? fields.map(h => h.label) : pdfColumns || fields.map(h => h.label);
    const rows = data.map(item => 
      fields.map(h => getExportValue(item, h.key))
    );

    autoTable(doc, {
      head: [columns],
      body: rows,
      startY,
      styles: { fontSize: 8, ...(pdfWideTable ? { cellWidth: 'wrap' as const, overflow: 'linebreak' as const, cellPadding: 2 } : {}) },
      ...(pdfWideTable ? { horizontalPageBreak: true, horizontalPageBreakRepeat: 0, horizontalPageBreakBehaviour: 'immediately' as const } : {}),
      headStyles: { fillColor: [41, 128, 185] }
    });

    doc.save(`${filename}.pdf`);
    toast.success('PDF exported successfully');
  };

  const handleExportExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const rows = [headers.map(header => header.label), ...data.map(item => headers.map(header => getExportValue(item, header.key)))];
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      sheet['!cols'] = headers.map(({ label }, index) => ({ wch: Math.min(45, Math.max(label.length + 2, ...rows.map(row => row[index].length + 2))) }));
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, 'Attendance');
      XLSX.writeFile(workbook, `${filename}.xlsx`);
      toast.success('Excel exported successfully');
    } catch {
      toast.error('Could not export Excel');
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap gap-1.5">
      <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={handleExportCSV}>
        <Download className="h-3 w-3" /> CSV
      </Button>
      {excel && <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={handleExportExcel}><Download className="h-3 w-3" /> Excel</Button>}

      <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={handleExportPDF}>
        <FileText className="h-3 w-3" /> PDF
      </Button>

      {onImport && (
        <label>
          <Button variant="outline" size="sm" className="h-8 text-xs gap-1" asChild>
            <span>
              <Upload className="h-3 w-3" /> Import
            </span>
          </Button>
          <input
            type="file"
            accept=".csv"
            onChange={handleImportCSV}
            className="hidden"
          />
        </label>
      )}
    </div>
  );
}
