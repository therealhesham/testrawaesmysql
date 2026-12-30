import Head from 'next/head';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Chart, LineController, BarController, DoughnutController, CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip as ChartTooltip, Legend } from 'chart.js';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import 'tailwindcss/tailwind.css';
import Layout from 'example/containers/Layout';
import { format } from 'date-fns';
import Skeleton, { SkeletonTheme } from 'react-loading-skeleton';
import 'react-loading-skeleton/dist/skeleton.css';
import { useRouter } from 'next/router';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { FileExcelOutlined, FilePdfOutlined } from '@ant-design/icons';
import { jwtDecode } from 'jwt-decode';
import Select from 'react-select';
import { ChevronDown } from 'lucide-react';
import type { HomemaidListStats } from 'lib/homemaidListStats';

// Dynamically import Leaflet components (SSR-safe)
const MapContainer = dynamic(() => import('react-leaflet').then(mod => mod.MapContainer), { ssr: false });
const TileLayer = dynamic(() => import('react-leaflet').then(mod => mod.TileLayer), { ssr: false });
const Marker = dynamic(() => import('react-leaflet').then(mod => mod.Marker), { ssr: false });
const Popup = dynamic(() => import('react-leaflet').then(mod => mod.Popup), { ssr: false });
const LeafletTooltip = dynamic(() => import('react-leaflet').then(mod => mod.Tooltip), { ssr: false });

// Register Chart.js components
Chart.register(LineController, BarController, DoughnutController, CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, ChartTooltip, Legend);

// Plugin مخصص لضمان وضوح الأعمدة الصغيرة في رسوم الإشغال
const minBarHeightPlugin = {
  id: 'minBarHeight',
  afterDatasetsDraw: (chart: any) => {
    if (chart.config.type !== 'bar') return;
    const ctx = chart.ctx;
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data || !chart.data?.datasets?.[0]?.data) return;
    
    const minHeight = 5; // حد أدنى للارتفاع بالبكسل
    const dataset = chart.data.datasets[0];
    // استخدام لون العمود من dataset إذا كان متاحاً
    const barColor = dataset.borderColor || dataset.backgroundColor || '#2d7a7a';

    meta.data.forEach((bar: any, index: number) => {
      const value = dataset.data[index];
      if (value != null && value > 0 && typeof value === 'number') {
        const barHeight = Math.abs(bar.height);
        if (barHeight < minHeight) {
          // رسم خط أدنى للعمود الصغير لضمان وضوحه
          ctx.save();
          ctx.strokeStyle = Array.isArray(barColor) ? barColor[0] : barColor;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(bar.x - bar.width / 2, bar.y);
          ctx.lineTo(bar.x + bar.width / 2, bar.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    });
  }
};

Chart.register(minBarHeightPlugin);

// Modal Component
const DataTableModal = ({ isOpen, onClose, title, columns, data, userName }: { isOpen: boolean; onClose: () => void; title: string; columns: string[]; data: any[]; userName: string }) => {
  if (!isOpen) return null;

  const exportToPDF = async () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;

    // تحميل الشعار والخط بالتوازي باستخدام Promise.all
    try {
      // تشغيل طلبات التحميل بالتوازي
      const [logoResponse, fontResponse] = await Promise.all([
        fetch('https://recruitmentrawaes.sgp1.cdn.digitaloceanspaces.com/coloredlogo.png'),
        fetch('/fonts/Amiri-Regular.ttf')
      ]);

      if (!fontResponse.ok) throw new Error('Failed to fetch font');

      // تحويل البيانات إلى blob بالتوازي
      const [logoBlob, fontBlob] = await Promise.all([
        logoResponse.blob(),
        fontResponse.blob()
      ]);

      // تحويل البيانات إلى base64 بالتوازي
      const [logoBase64, fontBase64] = await Promise.all([
        new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const base64 = (reader.result as string).split(',')[1];
            resolve(base64);
          };
          reader.readAsDataURL(logoBlob);
        }),
        new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const base64 = (reader.result as string).split(',')[1];
            resolve(base64);
          };
          reader.readAsDataURL(fontBlob);
        })
      ]);

      doc.addFileToVFS('Amiri-Regular.ttf', fontBase64);
      doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
      doc.setFont('Amiri', 'normal');
      
      // إعداد الجدول
      const tableHeaders = columns;
      const tableRows = data.map((row) => 
        columns.map((col) => row[col] || 'غير متوفر')
      );

      doc.autoTable({
        head: [tableHeaders],
        body: tableRows,
        styles: {
          font: 'Amiri',
          halign: 'right',
          fontSize: 10,
          cellPadding: 2,
          textColor: [0, 0, 0],
        },
        headStyles: {
          fillColor: [26, 77, 79],
          textColor: [255, 255, 255],
          halign: 'right',
        },
        margin: { top: 39, right: 10, left: 10 },
        didDrawPage: (data: any) => {
          const pageHeight = doc.internal.pageSize.height;
          const pageWidth = doc.internal.pageSize.width;

          // إضافة اللوجو أعلى الصفحة
          doc.addImage(logoBase64, 'PNG', pageWidth - 40, 10, 25, 25);

          // كتابة العنوان في أول صفحة فقط
          if (doc.getCurrentPageInfo().pageNumber === 1) {
            doc.setFontSize(12);
            doc.setFont('Amiri', 'normal');
            doc.text(title, pageWidth / 2, 20, { align: 'right' });
          }

          // الفوتر
          doc.setFontSize(10);
          doc.setFont('Amiri', 'normal');

          doc.text(userName || '', 10, pageHeight - 10, { align: 'left' });

          const pageNumber = `صفحة ${doc.getCurrentPageInfo().pageNumber}`;
          doc.text(pageNumber, pageWidth / 2, pageHeight - 10, { align: 'center' });

          const dateText =
            "التاريخ: " +
            new Date().toLocaleDateString('ar-EG', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            }) +
            "  الساعة: " +
            new Date().toLocaleTimeString('ar-EG', {
              hour: '2-digit',
              minute: '2-digit',
            });
          doc.text(dateText, pageWidth - 10, pageHeight - 10, { align: 'right' });
        },
        didParseCell: (data: any) => {
          data.cell.styles.halign = 'right';
        },
      });

      doc.save(`${title.replace(/\s+/g, '_')}.pdf`);
    } catch (error) {
      console.error('Error exporting PDF:', error);
      alert('حدث خطأ أثناء تصدير PDF');
    }
  };

  const exportToExcel = async () => {
    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet(title, { properties: { defaultColWidth: 20 } });
      
      // إعداد الأعمدة
      worksheet.columns = columns.map((col) => ({
        header: col,
        key: col,
        width: 20,
      }));

      // تنسيق رأس الجدول
      worksheet.getRow(1).font = { name: 'Amiri', size: 12 };
      worksheet.getRow(1).alignment = { horizontal: 'right' };
      worksheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1A4D4F' }
      };
      worksheet.getRow(1).font = { ...worksheet.getRow(1).font, color: { argb: 'FFFFFFFF' }, bold: true };

      // إضافة البيانات
      data.forEach((row) => {
        const excelRow: any = {};
        columns.forEach((col) => {
          excelRow[col] = row[col] || 'غير متوفر';
        });
        const addedRow = worksheet.addRow(excelRow);
        addedRow.alignment = { horizontal: 'right' };
      });

      // تصدير الملف
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.replace(/\s+/g, '_')}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting Excel:', error);
      alert('حدث خطأ أثناء تصدير Excel');
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-[9999] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl max-w-4xl w-full max-h-[80vh] overflow-auto z-[10000]" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b p-4 flex justify-between items-center">
          <h3 className="text-lg font-bold text-gray-800">{title}</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={exportToPDF}
              className="flex items-center gap-1 bg-teal-900 text-white px-3 py-1 rounded text-sm hover:bg-teal-800 transition duration-200"
            >
              <FilePdfOutlined />
              <span>PDF</span>
            </button>
            <button
              onClick={exportToExcel}
              className="flex items-center gap-1 bg-teal-900 text-white px-3 py-1 rounded text-sm hover:bg-teal-800 transition duration-200"
            >
              <FileExcelOutlined />
              <span>Excel</span>
            </button>
            <button onClick={onClose} className="text-gray-500 hover:text-gray-700 text-2xl">&times;</button>
          </div>
        </div>
        <div className="p-4">
          <div className="overflow-x-auto">
            <table className="min-w-full table-auto border-collapse text-sm">
              <thead>
                <tr className="bg-gray-50">
                  {columns.map((col, i) => (
                    <th key={i} className="border px-4 py-2 text-right font-semibold text-gray-700">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.length > 0 ? (
                  data.map((row, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      {columns.map((col, j) => (
                        <td key={j} className="border px-4 py-2 text-gray-800">{row[col] || '-'}</td>
                      ))}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={columns.length} className="text-center py-4 text-gray-500">لا توجد بيانات</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default function Home() {
  const router = useRouter();
  
  // Color palette
  const primaryColor = '#2d7a7a';
  const secondaryColor = '#45a5a5';
  const tertiaryColor = '#6fc9c9';
  const lightColor = '#a8e0e0';

  // State for data
  const [reportsData, setReportsData] = useState<any>(null);
  const [inLocationsData, setInLocationsData] = useState<any>(null);
  const [housedWorkerData, setHousedWorkerData] = useState<any>(null);
  const [ordersStatsData, setOrdersStatsData] = useState<any>(null);
  const [growthData, setGrowthData] = useState<any>(null);
  const [governmentalData, setGovernmentalData] = useState<any>(null);
  const [clientsData, setClientsData] = useState<any>(null);
  const [tasksData, setTasksData] = useState<any>(null);
  const [employeePerformanceData, setEmployeePerformanceData] = useState<any>(null);
  const [officesFinancialData, setOfficesFinancialData] = useState<any>(null);
  const [employeeCashStatsData, setEmployeeCashStatsData] = useState<any>(null);
  const [clientAccountsStatsData, setClientAccountsStatsData] = useState<any>(null);
  const [incomeStatementStatsData, setIncomeStatementStatsData] = useState<any>(null);
  const [musanadFinancialStatsData, setMusanadFinancialStatsData] = useState<any>(null);
  const [settlementStatsData, setSettlementStatsData] = useState<any>(null);
  const [taxMonthlyStatsData, setTaxMonthlyStatsData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [leafletLoaded, setLeafletLoaded] = useState(false);
  const [userName, setUserName] = useState('');
  
  // Separate period states for each chart
  const [ordersPeriod, setOrdersPeriod] = useState<string>('year');
  const [ordersStartDate, setOrdersStartDate] = useState<string>('');
  const [ordersEndDate, setOrdersEndDate] = useState<string>('');
  const [ordersMonthSelection, setOrdersMonthSelection] = useState<string>('current');

  const [monthlyOrdersPeriod, setMonthlyOrdersPeriod] = useState<string>('year');
  const [monthlyOrdersStartDate, setMonthlyOrdersStartDate] = useState<string>('');
  const [monthlyOrdersEndDate, setMonthlyOrdersEndDate] = useState<string>('');
  const [monthlyOrdersMonthSelection, setMonthlyOrdersMonthSelection] = useState<string>('current');
  const [monthlyOrdersData, setMonthlyOrdersData] = useState<any>(null);

  const [receivablesPeriod, setReceivablesPeriod] = useState<string>('year');
  const [receivablesStartDate, setReceivablesStartDate] = useState<string>('');
  const [receivablesEndDate, setReceivablesEndDate] = useState<string>('');
  const [receivablesMonthSelection, setReceivablesMonthSelection] = useState<string>('current');
  const [receivablesData, setReceivablesData] = useState<any>(null);
  
  const [growthPeriod, setGrowthPeriod] = useState<string>('year');
  const [growthStartDate, setGrowthStartDate] = useState<string>('');
  const [growthEndDate, setGrowthEndDate] = useState<string>('');
  const [growthMonthSelection, setGrowthMonthSelection] = useState<string>('current');
  
  const [nationalityTrendsPeriod, setNationalityTrendsPeriod] = useState<string>('year');
  const [nationalityTrendsStartDate, setNationalityTrendsStartDate] = useState<string>('');
  const [nationalityTrendsEndDate, setNationalityTrendsEndDate] = useState<string>('');
  const [nationalityTrendsMonthSelection, setNationalityTrendsMonthSelection] = useState<string>('current');
  const [nationalityTrendsData, setNationalityTrendsData] = useState<any>(null);
  
  const [tasksPeriod, setTasksPeriod] = useState<string>('year');
  const [tasksStartDate, setTasksStartDate] = useState<string>('');
  const [tasksEndDate, setTasksEndDate] = useState<string>('');
  const [tasksMonthSelection, setTasksMonthSelection] = useState<string>('current');

  const [employeePerformancePeriod, setEmployeePerformancePeriod] = useState<string>('year');
  const [employeePerformanceStartDate, setEmployeePerformanceStartDate] = useState<string>('');
  const [employeePerformanceEndDate, setEmployeePerformanceEndDate] = useState<string>('');
  const [employeePerformanceMonthSelection, setEmployeePerformanceMonthSelection] = useState<string>('current');
  
  const [employeeOrdersPeriod, setEmployeeOrdersPeriod] = useState<string>('year');
  const [employeeOrdersStartDate, setEmployeeOrdersStartDate] = useState<string>('');
  const [employeeOrdersEndDate, setEmployeeOrdersEndDate] = useState<string>('');
  const [employeeOrdersMonthSelection, setEmployeeOrdersMonthSelection] = useState<string>('current');
  const [employeeOrdersData, setEmployeeOrdersData] = useState<any>(null);

  const [bookedEmployeesByOfficePeriod, setBookedEmployeesByOfficePeriod] = useState<string>('year');
  const [bookedEmployeesByOfficeStartDate, setBookedEmployeesByOfficeStartDate] = useState<string>('');
  const [bookedEmployeesByOfficeEndDate, setBookedEmployeesByOfficeEndDate] = useState<string>('');
  const [bookedEmployeesByOfficeMonthSelection, setBookedEmployeesByOfficeMonthSelection] = useState<string>('current');
  const [bookedEmployeesByOfficeData, setBookedEmployeesByOfficeData] = useState<any>(null);
  
  const [officesFinancialPeriod, setOfficesFinancialPeriod] = useState<string>('year');
  const [officesFinancialStartDate, setOfficesFinancialStartDate] = useState<string>('');
  const [officesFinancialEndDate, setOfficesFinancialEndDate] = useState<string>('');
  const [officesFinancialMonthSelection, setOfficesFinancialMonthSelection] = useState<string>('current');
  
  const [employeeCashStatsPeriod, setEmployeeCashStatsPeriod] = useState<string>('year');
  const [employeeCashStatsStartDate, setEmployeeCashStatsStartDate] = useState<string>('');
  const [employeeCashStatsEndDate, setEmployeeCashStatsEndDate] = useState<string>('');
  const [employeeCashStatsMonthSelection, setEmployeeCashStatsMonthSelection] = useState<string>('current');
  
  const [clientAccountsStatsPeriod, setClientAccountsStatsPeriod] = useState<string>('year');
  const [clientAccountsStatsStartDate, setClientAccountsStatsStartDate] = useState<string>('');
  const [clientAccountsStatsEndDate, setClientAccountsStatsEndDate] = useState<string>('');
  const [clientAccountsStatsMonthSelection, setClientAccountsStatsMonthSelection] = useState<string>('current');
  
  const [incomeStatementStatsPeriod, setIncomeStatementStatsPeriod] = useState<string>('year');
  const [incomeStatementStatsStartDate, setIncomeStatementStatsStartDate] = useState<string>('');
  const [incomeStatementStatsEndDate, setIncomeStatementStatsEndDate] = useState<string>('');
  const [incomeStatementStatsMonthSelection, setIncomeStatementStatsMonthSelection] = useState<string>('current');
  
  const [musanadFinancialStatsPeriod, setMusanadFinancialStatsPeriod] = useState<string>('year');
  const [musanadFinancialStatsStartDate, setMusanadFinancialStatsStartDate] = useState<string>('');
  const [musanadFinancialStatsEndDate, setMusanadFinancialStatsEndDate] = useState<string>('');
  const [musanadFinancialStatsMonthSelection, setMusanadFinancialStatsMonthSelection] = useState<string>('current');

  const [settlementStatsPeriod, setSettlementStatsPeriod] = useState<string>('year');
  const [settlementStatsStartDate, setSettlementStatsStartDate] = useState<string>('');
  const [settlementStatsEndDate, setSettlementStatsEndDate] = useState<string>('');
  const [settlementStatsMonthSelection, setSettlementStatsMonthSelection] = useState<string>('current');

  const [taxMonthlyStatsPeriod, setTaxMonthlyStatsPeriod] = useState<string>('year');
  const [taxMonthlyStatsStartDate, setTaxMonthlyStatsStartDate] = useState<string>('');
  const [taxMonthlyStatsEndDate, setTaxMonthlyStatsEndDate] = useState<string>('');
  const [taxMonthlyStatsMonthSelection, setTaxMonthlyStatsMonthSelection] = useState<string>('current');

  const [promissoryNotesClients, setPromissoryNotesClients] = useState<any[]>([]);
  const [promissoryNotesLoading, setPromissoryNotesLoading] = useState(true);

  // Sources filter states
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [availableSources, setAvailableSources] = useState<string[]>([]);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTitle, setModalTitle] = useState('');
  const [modalColumns, setModalColumns] = useState<string[]>([]);
  const [modalData, setModalData] = useState<any[]>([]);

  const openModal = (title: string, columns: string[], data: any[]) => {
    setModalTitle(title);
    setModalColumns(columns);
    setModalData(data);
    setModalOpen(true);
  };

  // Handler for city clicks - navigate to clients page with city filter
  const handleCityClick = (cityName: string) => {
    // Convert Arabic city name to English if needed
    const englishCityName = Object.entries(arabicRegionMap).find(
      ([_, arabic]) => arabic === cityName
    )?.[0] || cityName;
    router.push(`/admin/clients?city=${encodeURIComponent(englishCityName)}`);
  };

  // Handler for source clicks - navigate to clients page (we'll need to check if source filter is supported)
  const handleSourceClick = (source: string) => {
    // Navigate to clients page - you may need to add source filter support
    router.push(`/admin/clients?source=${encodeURIComponent(source)}`);
  };

  // Handler for nationality clicks - navigate to bookedlist with nationality filter
  const handleNationalityClick = (nationality: string) => {
    router.push(`/admin/bookedlist?Nationality=${encodeURIComponent(nationality)}`);
  };

  // Fetch data
  const fetchHousedWorkerData = async () => {
    try {
      const response = await fetch('/api/reports/housedworker');
      const data = await response.json();
      setHousedWorkerData(data);
    } catch (error) {
      console.error('Error fetching housed worker data:', error);
    }
  };

  const fetchInLocationsData = async () => {
    try {
      const response = await fetch('/api/reports/inlocations');
      const data = await response.json();
      setInLocationsData(data);
    } catch (error) {
      console.error('Error fetching in locations data:', error);
    }
  };

  const fetchBookedEmployeesByOfficeData = async () => {
    try {
      const url = bookedEmployeesByOfficePeriod === 'custom'
        ? `/api/reports/booked-employees-by-office`
        : `/api/reports/booked-employees-by-office?period=${bookedEmployeesByOfficePeriod}${bookedEmployeesByOfficePeriod === 'month' ? `&monthSelection=${bookedEmployeesByOfficeMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: bookedEmployeesByOfficePeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: bookedEmployeesByOfficePeriod === 'custom' ? JSON.stringify({ period: bookedEmployeesByOfficePeriod, startDate: bookedEmployeesByOfficeStartDate, endDate: bookedEmployeesByOfficeEndDate }) : undefined,
      });
      const data = await response.json();
      setBookedEmployeesByOfficeData(data);
    } catch (error) {
      console.error('Error fetching booked employees by office data:', error);
    }
  };

  const fetchEmployeePerformanceData = async () => {
    try {
      const url = employeePerformancePeriod === 'custom'
        ? `/api/reports/employee-performance`
        : `/api/reports/employee-performance?period=${employeePerformancePeriod}${employeePerformancePeriod === 'month' ? `&monthSelection=${employeePerformanceMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: employeePerformancePeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: employeePerformancePeriod === 'custom' ? JSON.stringify({ period: employeePerformancePeriod, startDate: employeePerformanceStartDate, endDate: employeePerformanceEndDate }) : undefined,
      });
      const data = await response.json();
      setEmployeePerformanceData(data);
    } catch (error) {
      console.error('Error fetching employee performance data:', error);
    }
  };

  const fetchEmployeeOrdersData = async () => {
    try {
      const url = employeeOrdersPeriod === 'custom'
        ? `/api/reports/employee-performance`
        : `/api/reports/employee-performance?period=${employeeOrdersPeriod}${employeeOrdersPeriod === 'month' ? `&monthSelection=${employeeOrdersMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: employeeOrdersPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: employeeOrdersPeriod === 'custom' ? JSON.stringify({ period: employeeOrdersPeriod, startDate: employeeOrdersStartDate, endDate: employeeOrdersEndDate }) : undefined,
      });
      const data = await response.json();
      setEmployeeOrdersData(data);
    } catch (error) {
      console.error('Error fetching employee orders data:', error);
    }
  };

  const fetchOfficesFinancialData = async () => {
    try {
      const url = officesFinancialPeriod === 'custom'
        ? `/api/reports/offices-financial`
        : `/api/reports/offices-financial?period=${officesFinancialPeriod}${officesFinancialPeriod === 'month' ? `&monthSelection=${officesFinancialMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: officesFinancialPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: officesFinancialPeriod === 'custom' ? JSON.stringify({ period: officesFinancialPeriod, startDate: officesFinancialStartDate, endDate: officesFinancialEndDate }) : undefined,
      });
      const data = await response.json();
      setOfficesFinancialData(data);
    } catch (error) {
      console.error('Error fetching offices financial data:', error);
    }
  };

  const fetchEmployeeCashStatsData = async () => {
    try {
      const url = employeeCashStatsPeriod === 'custom'
        ? `/api/reports/employee-cash-stats`
        : `/api/reports/employee-cash-stats?period=${employeeCashStatsPeriod}${employeeCashStatsPeriod === 'month' ? `&monthSelection=${employeeCashStatsMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: employeeCashStatsPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: employeeCashStatsPeriod === 'custom' ? JSON.stringify({ period: employeeCashStatsPeriod, startDate: employeeCashStatsStartDate, endDate: employeeCashStatsEndDate }) : undefined,
      });
      const data = await response.json();
      setEmployeeCashStatsData(data);
    } catch (error) {
      console.error('Error fetching employee cash stats data:', error);
    }
  };

  const fetchClientAccountsStatsData = async () => {
    try {
      const url = clientAccountsStatsPeriod === 'custom'
        ? `/api/reports/client-accounts-stats`
        : `/api/reports/client-accounts-stats?period=${clientAccountsStatsPeriod}${clientAccountsStatsPeriod === 'month' ? `&monthSelection=${clientAccountsStatsMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: clientAccountsStatsPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: clientAccountsStatsPeriod === 'custom' ? JSON.stringify({ period: clientAccountsStatsPeriod, startDate: clientAccountsStatsStartDate, endDate: clientAccountsStatsEndDate }) : undefined,
      });
      const data = await response.json();
      setClientAccountsStatsData(data);
    } catch (error) {
      console.error('Error fetching client accounts stats data:', error);
    }
  };

  const fetchIncomeStatementStatsData = async () => {
    try {
      const url = incomeStatementStatsPeriod === 'custom'
        ? `/api/reports/income-statement-stats?zakatRate=2.5`
        : `/api/reports/income-statement-stats?zakatRate=2.5&period=${incomeStatementStatsPeriod}${incomeStatementStatsPeriod === 'month' ? `&monthSelection=${incomeStatementStatsMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: incomeStatementStatsPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: incomeStatementStatsPeriod === 'custom' ? JSON.stringify({ period: incomeStatementStatsPeriod, startDate: incomeStatementStatsStartDate, endDate: incomeStatementStatsEndDate, zakatRate: 2.5 }) : undefined,
      });
      const data = await response.json();
      setIncomeStatementStatsData(data);
    } catch (error) {
      console.error('Error fetching income statement stats data:', error);
    }
  };

  const fetchMusanadFinancialStatsData = async () => {
    try {
      const url = musanadFinancialStatsPeriod === 'custom'
        ? `/api/reports/musanad-financial-stats`
        : `/api/reports/musanad-financial-stats?period=${musanadFinancialStatsPeriod}${musanadFinancialStatsPeriod === 'month' ? `&monthSelection=${musanadFinancialStatsMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: musanadFinancialStatsPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: musanadFinancialStatsPeriod === 'custom' ? JSON.stringify({ period: musanadFinancialStatsPeriod, startDate: musanadFinancialStatsStartDate, endDate: musanadFinancialStatsEndDate }) : undefined,
      });
      const data = await response.json();
      setMusanadFinancialStatsData(data);
    } catch (error) {
      console.error('Error fetching musanad financial stats data:', error);
    }
  };

  const fetchSettlementStatsData = async () => {
    try {
      const url = settlementStatsPeriod === 'custom'
        ? `/api/reports/settlement-stats`
        : `/api/reports/settlement-stats?period=${settlementStatsPeriod}${settlementStatsPeriod === 'month' ? `&monthSelection=${settlementStatsMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: settlementStatsPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: settlementStatsPeriod === 'custom' ? JSON.stringify({ period: settlementStatsPeriod, startDate: settlementStatsStartDate, endDate: settlementStatsEndDate }) : undefined,
      });
      const data = await response.json();
      setSettlementStatsData(data);
    } catch (error) {
      console.error('Error fetching settlement stats data:', error);
    }
  };

  const fetchTaxMonthlyStatsData = async () => {
    try {
      const url = taxMonthlyStatsPeriod === 'custom'
        ? `/api/tax/monthly-stats`
        : `/api/tax/monthly-stats?period=${taxMonthlyStatsPeriod}${taxMonthlyStatsPeriod === 'month' ? `&monthSelection=${taxMonthlyStatsMonthSelection}` : ''}`;
      
      const response = await fetch(url, {
        method: taxMonthlyStatsPeriod === 'custom' ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: taxMonthlyStatsPeriod === 'custom' ? JSON.stringify({ period: taxMonthlyStatsPeriod, startDate: taxMonthlyStatsStartDate, endDate: taxMonthlyStatsEndDate }) : undefined,
      });
      const data = await response.json();
      setTaxMonthlyStatsData(data);
    } catch (error) {
      console.error('Error fetching tax monthly stats data:', error);
    }
  };

  const regionMap: { [key: string]: string } = {
    'Ar Riyāḍ': 'sa-ri',
    'Makkah al Mukarramah': 'sa-mk',
    'Al Madīnah al Munawwarah': 'sa-md',
    'Ash Sharqīyah': 'sa-sh',
    'Asīr': 'sa-as',
    'Tabūk': 'sa-tb',
    'Al Ḩudūd ash Shamālīyah': 'sa-hs',
    'Jazan': 'sa-jz',
    'Najrān': 'sa-nj',
    'Al Bāḩah': 'sa-bh',
    'Al Jawf': 'sa-ju',
    'Al Qaşīm': 'sa-qs',
    'Ḩa\'il': 'sa-hl',
  };

 const arabicRegionMap: { [key: string]: string } = {
     'Riyadh': 'الرياض',
    'Al-Kharj': 'الخرج',
    'Ad Diriyah': 'الدرعية',
    'Al Majma\'ah': 'المجمعة',
    'Al Zulfi': 'الزلفي',
    'Ad Dawadimi': 'الدوادمي',
    'Wadi Ad Dawasir': 'وادي الدواسر',
    'Afif': 'عفيف',
    'Al Quway\'iyah': 'القويعية',
    'Shaqra': 'شقراء',
    'Hotat Bani Tamim': 'حوطة بني تميم',

    'Makkah': 'مكة المكرمة',
    'Jeddah': 'جدة',
    'Taif': 'الطائف',
    'Rabigh': 'رابغ',
    'Al Qunfudhah': 'القنفذة',
    'Al Lith': 'الليث',
    'Khulais': 'خليص',
    'Ranyah': 'رنية',
    'Turabah': 'تربة',

    'Madinah': 'المدينة المنورة',
    'Yanbu': 'ينبع',
    'Al Ula': 'العلا',
    'Badr': 'بدر',
    'Al Hinakiyah': 'الحناكية',
    'Mahd Al Dhahab': 'مهد الذهب',

    'Dammam': 'الدمام',
    'Al Khobar': 'الخبر',
    'Dhahran': 'الظهران',
    'Al Ahsa': 'الأحساء',
    'Al Hufuf': 'الهفوف',
    'Al Mubarraz': 'المبرز',
    'Jubail': 'الجبيل',
    'Hafr Al Batin': 'حفر الباطن',
    'Al Khafji': 'الخفجي',
    'Ras Tanura': 'رأس تنورة',
    'Qatif': 'القطيف',
    'Abqaiq': 'بقيق',
    'Nairiyah': 'النعيرية',
    'Qaryat Al Ulya': 'قرية العليا',

    'Buraydah': 'بريدة',
    'Unaizah': 'عنيزة',
    'Ar Rass': 'الرس',
    'Al Bukayriyah': 'البكيرية',
    'Al Badaye': 'البدائع',
    'Al Mithnab': 'المذنب',
    'Riyad Al Khabra': 'رياض الخبراء',

    'Abha': 'أبها',
    'Khamis Mushait': 'خميس مشيط',
    'Bisha': 'بيشة',
    'Mahayil': 'محايل عسير',
    'Al Namas': 'النماص',
    'Tanomah': 'تنومة',
    'Ahad Rafidah': 'أحد رفيدة',
    'Sarat Abidah': 'سراة عبيدة',
    'Balqarn': 'بلقرن',

    'Tabuk': 'تبوك',
    'Duba': 'ضباء',
    'Al Wajh': 'الوجه',
    'Umluj': 'أملج',
    'Tayma': 'تيماء',
    'Haqi': 'حقل',

    'Hail': 'حائل',
    'Baqa': 'بقعاء',
    'Al Ghazalah': 'الغزالة',

    'Arar': 'عرعر',
    'Rafha': 'رفحاء',
    'Turaif': 'طريف',

    'Jazan': 'جازان',
    'Sabya': 'صبيا',
    'Abu Arish': 'أبو عريش',
    'Samtah': 'صامطة',
    'Baish': 'بيش',
    'Ad Darb': 'الدرب',
    'Al Aridah': 'العارضة',
    'Fifa': 'فيفاء',

    'Najran': 'نجران',
    'Sharurah': 'شرورة',
    'Hubuna': 'حبونا',

    'Al Baha': 'الباحة',
    'Baljurashi': 'بلجرشي',
    'Al Mandq': 'المندق',
    'Al Makhwah': 'المخواة',
    'Qilwah': 'قلوة',

    'Sakaka': 'سكاكا',
    'Dumat Al Jandal': 'دومة الجندل',
    'Al Qurayyat': 'القريات',
    'Tabarjal': 'طبرجل'
  };

  // خريطة عكسية من hc-key إلى الاسم الإنجليزي للمدينة
  const hcKeyToEnglishMap: { [key: string]: string } = {
    'sa-ri': 'Ar Riyāḍ',
    'sa-mk': 'Makkah al Mukarramah',
    'sa-md': 'Al Madīnah al Munawwarah',
    'sa-sh': 'Ash Sharqīyah',
    'sa-as': 'Asīr',
    'sa-tb': 'Tabūk',
    'sa-hs': 'Al Ḩudūd ash Shamālīyah',
    'sa-jz': 'Jazan',
    'sa-nj': 'Najrān',
    'sa-bh': 'Al Bāḩah',
    'sa-ju': 'Al Jawf',
    'sa-qs': 'Al Qaşīm',
    'sa-hl': 'Ḩa\'il',
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        const decoded: any = jwtDecode(token);
        setUserName(decoded.username || '');
      } catch (error) {
        console.error('Error decoding token:', error);
      }
    }
  }, []);

  // Extract available sources from ordersStatsData
  useEffect(() => {
    if (ordersStatsData?.SourcesStats) {
      const sources = ordersStatsData.SourcesStats
        .filter((item: any) => item.Source != null && item.Source !== undefined && item.Source !== '')
        .map((item: any) => item.Source || 'غير محدد');
      setAvailableSources(sources);
      // Initialize selectedSources with all sources if empty
      setSelectedSources((prev) => prev.length === 0 ? sources : prev);
    }
  }, [ordersStatsData]);

  // Separate useEffect for tasks data to avoid re-rendering entire page
  useEffect(() => {
    const fetchTasksData = async () => {
      try {
        const tasksUrl = tasksPeriod === 'custom'
          ? `/api/reports/tasks`
          : `/api/reports/tasks?period=${tasksPeriod}${tasksPeriod === 'month' ? `&monthSelection=${tasksMonthSelection}` : ''}`;
        
        const tasksResponse = await fetch(tasksUrl, {
          method: tasksPeriod === 'custom' ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json' },
          body: tasksPeriod === 'custom' ? JSON.stringify({ period: tasksPeriod, startDate: tasksStartDate, endDate: tasksEndDate }) : undefined,
        });
        const tasks = await tasksResponse.json();
        setTasksData(tasks);
      } catch (error) {
        console.error('Error fetching tasks data:', error);
      }
    };

    fetchTasksData();
  }, [tasksPeriod, tasksStartDate, tasksEndDate, tasksMonthSelection]);

  useEffect(() => {
    const fetchNationalityTrendsData = async () => {
      try {
        const trendsUrl = nationalityTrendsPeriod === 'custom'
          ? `/api/reports/nationality-trends`
          : `/api/reports/nationality-trends?period=${nationalityTrendsPeriod}${nationalityTrendsPeriod === 'month' ? `&monthSelection=${nationalityTrendsMonthSelection}` : ''}`;
        
        const trendsResponse = await fetch(trendsUrl, {
          method: nationalityTrendsPeriod === 'custom' ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json' },
          body: nationalityTrendsPeriod === 'custom' ? JSON.stringify({ period: nationalityTrendsPeriod, startDate: nationalityTrendsStartDate, endDate: nationalityTrendsEndDate }) : undefined,
        });
        const trends = await trendsResponse.json();
        setNationalityTrendsData(trends);
      } catch (error) {
        console.error('Error fetching nationality trends data:', error);
      }
    };

    fetchNationalityTrendsData();
  }, [nationalityTrendsPeriod, nationalityTrendsStartDate, nationalityTrendsEndDate, nationalityTrendsMonthSelection]);

  useEffect(() => {
    fetchEmployeeOrdersData();
  }, [employeeOrdersPeriod, employeeOrdersStartDate, employeeOrdersEndDate, employeeOrdersMonthSelection]);

  useEffect(() => {
    fetchBookedEmployeesByOfficeData();
  }, [bookedEmployeesByOfficePeriod, bookedEmployeesByOfficeStartDate, bookedEmployeesByOfficeEndDate, bookedEmployeesByOfficeMonthSelection]);

  useEffect(() => {
    fetchEmployeePerformanceData();
  }, [employeePerformancePeriod, employeePerformanceStartDate, employeePerformanceEndDate, employeePerformanceMonthSelection]);

  useEffect(() => {
    fetchOfficesFinancialData();
  }, [officesFinancialPeriod, officesFinancialStartDate, officesFinancialEndDate, officesFinancialMonthSelection]);

  useEffect(() => {
    fetchEmployeeCashStatsData();
  }, [employeeCashStatsPeriod, employeeCashStatsStartDate, employeeCashStatsEndDate, employeeCashStatsMonthSelection]);

  useEffect(() => {
    fetchClientAccountsStatsData();
  }, [clientAccountsStatsPeriod, clientAccountsStatsStartDate, clientAccountsStatsEndDate, clientAccountsStatsMonthSelection]);

  useEffect(() => {
    fetchIncomeStatementStatsData();
  }, [incomeStatementStatsPeriod, incomeStatementStatsStartDate, incomeStatementStatsEndDate, incomeStatementStatsMonthSelection]);

  useEffect(() => {
    fetchMusanadFinancialStatsData();
  }, [musanadFinancialStatsPeriod, musanadFinancialStatsStartDate, musanadFinancialStatsEndDate, musanadFinancialStatsMonthSelection]);

  useEffect(() => {
    fetchSettlementStatsData();
  }, [settlementStatsPeriod, settlementStatsStartDate, settlementStatsEndDate, settlementStatsMonthSelection]);

  useEffect(() => {
    fetchTaxMonthlyStatsData();
  }, [taxMonthlyStatsPeriod, taxMonthlyStatsStartDate, taxMonthlyStatsEndDate, taxMonthlyStatsMonthSelection]);

  // Initial data fetch - only once on mount
  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        setLoading(true);

        // تشغيل جميع طلبات API بالتوازي باستخدام Promise.all
        const [reportsResponse, governmentalResponse, clientsResponse] = await Promise.all([
          fetch('/api/reports'),
          fetch('/api/reports/governmental'),
          fetch('/api/report/clients')
        ]);

        const [reports, governmental, clients] = await Promise.all([
          reportsResponse.json(),
          governmentalResponse.json(),
          clientsResponse.json()
        ]);

        setReportsData(reports);
        setGovernmentalData(governmental);
        setClientsData(clients);
      } catch (error) {
        console.error('Error fetching initial data:', error);
      } finally {
        setLoading(false);
      }
    };

    // تشغيل جميع عمليات جلب البيانات بالتوازي
    Promise.all([
      fetchInitialData(),
      fetchHousedWorkerData(),
      fetchInLocationsData()
    ]).catch(error => {
      console.error('Error fetching initial data:', error);
    });
  }, []); // Empty dependency array - only run on mount

  useEffect(() => {
    let cancelled = false;
    setPromissoryNotesLoading(true);
    (async () => {
      try {
        const res = await fetch('/api/reports/clients-with-promissory-notes');
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled) {
          setPromissoryNotesClients(data);
        }
      } catch (e) {
        if (!cancelled) console.error('Failed to load promissory notes clients:', e);
      } finally {
        if (!cancelled) setPromissoryNotesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Separate useEffect for orders stats
  useEffect(() => {
    const fetchOrdersStats = async () => {
      try {
        const ordersStatsUrl = ordersPeriod === 'custom'
          ? `/api/reports/orders`
          : `/api/reports/orders?period=${ordersPeriod}${ordersPeriod === 'month' ? `&monthSelection=${ordersMonthSelection}` : ''}`;
        
        const ordersStatsResponse = await fetch(ordersStatsUrl, {
          method: ordersPeriod === 'custom' ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json' },
          body: ordersPeriod === 'custom' ? JSON.stringify({ period: ordersPeriod, startDate: ordersStartDate, endDate: ordersEndDate }) : undefined,
        });
        const ordersStats = await ordersStatsResponse.json();
        setOrdersStatsData(ordersStats);
      } catch (error) {
        console.error('Error fetching orders stats:', error);
      }
    };

    fetchOrdersStats();
  }, [ordersPeriod, ordersStartDate, ordersEndDate, ordersMonthSelection]);

  // Separate useEffect for growth data
  useEffect(() => {
    const fetchGrowthData = async () => {
      try {
        const growthUrl = growthPeriod === 'custom'
          ? `/api/reports/orders`
          : `/api/reports/orders?period=${growthPeriod}${growthPeriod === 'month' ? `&monthSelection=${growthMonthSelection}` : ''}`;
        
        const growthResponse = await fetch(growthUrl, {
          method: growthPeriod === 'custom' ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json' },
          body: growthPeriod === 'custom' ? JSON.stringify({ period: growthPeriod, startDate: growthStartDate, endDate: growthEndDate }) : undefined,
        });
        const growth = await growthResponse.json();
        setGrowthData(growth);
      } catch (error) {
        console.error('Error fetching growth data:', error);
      }
    };

    fetchGrowthData();
  }, [growthPeriod, growthStartDate, growthEndDate, growthMonthSelection]);

  // Separate useEffect for monthly orders data
  useEffect(() => {
    const fetchMonthlyOrdersData = async () => {
      try {
        const monthlyOrdersUrl = monthlyOrdersPeriod === 'custom'
          ? `/api/reports/orders`
          : `/api/reports/orders?period=${monthlyOrdersPeriod}${monthlyOrdersPeriod === 'month' ? `&monthSelection=${monthlyOrdersMonthSelection}` : ''}`;
        
        const monthlyOrdersResponse = await fetch(monthlyOrdersUrl, {
          method: monthlyOrdersPeriod === 'custom' ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json' },
          body: monthlyOrdersPeriod === 'custom' ? JSON.stringify({ period: monthlyOrdersPeriod, startDate: monthlyOrdersStartDate, endDate: monthlyOrdersEndDate }) : undefined,
        });
        const monthlyOrders = await monthlyOrdersResponse.json();
        setMonthlyOrdersData(monthlyOrders);
      } catch (error) {
        console.error('Error fetching monthly orders data:', error);
      }
    };

    fetchMonthlyOrdersData();
  }, [monthlyOrdersPeriod, monthlyOrdersStartDate, monthlyOrdersEndDate, monthlyOrdersMonthSelection]);

  // Separate useEffect for receivables data
  useEffect(() => {
    const fetchReceivablesData = async () => {
      try {
        const receivablesUrl = receivablesPeriod === 'custom'
          ? `/api/reports/receivables-stats`
          : `/api/reports/receivables-stats?period=${receivablesPeriod}${receivablesPeriod === 'month' ? `&monthSelection=${receivablesMonthSelection}` : ''}`;
        
        const receivablesResponse = await fetch(receivablesUrl, {
          method: receivablesPeriod === 'custom' ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json' },
          body: receivablesPeriod === 'custom' ? JSON.stringify({ period: receivablesPeriod, startDate: receivablesStartDate, endDate: receivablesEndDate }) : undefined,
        });
        const receivables = await receivablesResponse.json();
        setReceivablesData(receivables);
      } catch (error) {
        console.error('Error fetching receivables data:', error);
      }
    };

    fetchReceivablesData();
  }, [receivablesPeriod, receivablesStartDate, receivablesEndDate, receivablesMonthSelection]);

  // إحداثيات المدن السعودية (مطابقة مع arabicRegionMap)
  const saudiCityCoordinates: { [key: string]: [number, number] } = {
    // المنطقة الوسطى (الرياض)
    'Riyadh': [24.7136, 46.6753],
    'Al-Kharj': [24.1556, 47.3056],
    'Ad Diriyah': [24.7375, 46.5753],
    'Al Majma\'ah': [25.9000, 45.3500],
    'Al Zulfi': [26.3000, 44.8000],
    'Ad Dawadimi': [24.5000, 44.3833],
    'Wadi Ad Dawasir': [20.4667, 44.7833],
    'Afif': [23.9167, 42.9167],
    'Al Quway\'iyah': [24.0667, 45.2833],
    'Shaqra': [25.2500, 45.2500],
    'Hotat Bani Tamim': [23.6333, 46.7000],

    // المنطقة الغربية (مكة المكرمة)
    'Makkah': [21.3891, 39.8579],
    'Jeddah': [21.4858, 39.1925],
    'Taif': [21.2703, 40.4158],
    'Rabigh': [22.8000, 39.0333],
    'Al Qunfudhah': [19.1333, 41.0833],
    'Al Lith': [20.1500, 40.2833],
    'Khulais': [21.6667, 39.2000],
    'Ranyah': [20.0500, 42.0500],
    'Turabah': [21.2167, 41.6333],

    // المدينة المنورة
    'Madinah': [24.5247, 39.5692],
    'Yanbu': [24.0883, 38.0619],
    'Al Ula': [26.6167, 37.9167],
    'Badr': [23.7833, 38.8000],
    'Al Hinakiyah': [24.8000, 40.2000],
    'Mahd Al Dhahab': [23.5000, 40.8667],

    // المنطقة الشرقية
    'Dammam': [26.4207, 50.0888],
    'Al Khobar': [26.2172, 50.1971],
    'Dhahran': [26.2361, 50.0392],
    'Al Ahsa': [25.4297, 49.6206],
    'Al Hufuf': [25.3600, 49.5900],
    'Al Mubarraz': [25.4000, 49.5833],
    'Jubail': [27.0174, 49.6225],
    'Hafr Al Batin': [28.4333, 45.9667],
    'Al Khafji': [28.4167, 48.5000],
    'Ras Tanura': [26.6500, 50.1667],
    'Qatif': [26.5194, 49.9881],
    'Abqaiq': [25.9333, 49.6667],
    'Nairiyah': [27.5167, 48.4833],
    'Qaryat Al Ulya': [27.3167, 48.4167],

    // القصيم
    'Buraydah': [26.3264, 43.9750],
    'Unaizah': [26.0833, 43.9833],
    'Ar Rass': [25.8667, 43.5000],
    'Al Bukayriyah': [26.1333, 43.6500],
    'Al Badaye': [26.4000, 44.2000],
    'Al Mithnab': [25.8667, 44.2167],
    'Riyad Al Khabra': [25.5167, 45.2000],

    // عسير
    'Abha': [18.2164, 42.5053],
    'Khamis Mushait': [18.3000, 42.7333],
    'Bisha': [20.0000, 42.6000],
    'Mahayil': [18.5167, 42.0500],
    'Al Namas': [19.1500, 42.1167],
    'Tanomah': [19.1667, 42.0833],
    'Ahad Rafidah': [18.2167, 42.8333],
    'Sarat Abidah': [19.6167, 43.7000],
    'Balqarn': [19.3000, 41.9500],

    // تبوك
    'Tabuk': [28.3838, 36.5550],
    'Duba': [27.3500, 35.7000],
    'Al Wajh': [26.2333, 36.4667],
    'Umluj': [25.0500, 37.2667],
    'Tayma': [27.6333, 38.5500],
    'Haqi': [29.3000, 36.0667],

    // حائل
    'Hail': [27.5219, 41.6901],
    'Baqa': [27.4167, 41.7000],
    'Al Ghazalah': [27.6000, 41.7000],

    // الحدود الشمالية
    'Arar': [30.9833, 41.0167],
    'Rafha': [29.6333, 43.5000],
    'Turaif': [31.6833, 38.6500],

    // جازان
    'Jazan': [16.8892, 42.5511],
    'Sabya': [17.1500, 42.6167],
    'Abu Arish': [16.9667, 42.8333],
    'Samtah': [16.6000, 42.9500],
    'Baish': [17.3333, 42.7333],
    'Ad Darb': [17.7167, 42.2500],
    'Al Aridah': [16.9167, 42.7167],
    'Fifa': [17.2500, 43.1000],

    // نجران
    'Najran': [17.4917, 44.1319],
    'Sharurah': [17.5000, 47.2167],
    'Hubuna': [17.3500, 44.2000],

    // الباحة
    'Al Baha': [20.0129, 41.4677],
    'Baljurashi': [20.0167, 41.4500],
    'Al Mandq': [20.0833, 41.2833],
    'Al Makhwah': [20.0167, 41.2833],
    'Qilwah': [20.0167, 41.4500],

    // الجوف
    'Sakaka': [29.8113, 40.2096],
    'Dumat Al Jandal': [29.8167, 39.8667],
    'Al Qurayyat': [31.3333, 37.3333],
    'Tabarjal': [30.5000, 38.2167],

    // إحداثيات المناطق (للتوافق مع البيانات القديمة)
    'Ar Riyāḍ': [24.7136, 46.6753],
    'Makkah al Mukarramah': [21.3891, 39.8579],
    'Al Madīnah al Munawwarah': [24.5247, 39.5692],
    'Ash Sharqīyah': [26.4207, 50.0888],
    'Asīr': [18.2164, 42.5053],
    'Tabūk': [28.3838, 36.5550],
    'Al Ḩudūd ash Shamālīyah': [30.9833, 41.0167],
    'Najrān': [17.4917, 44.1319],
    'Al Bāḩah': [20.0129, 41.4677],
    'Al Jawf': [29.8113, 40.2096],
    'Al Qaşīm': [26.3264, 43.9750],
    'Ḩa\'il': [27.5219, 41.6901],
  };

  // Map data for Leaflet
  const mapData = reportsData?.citiesSources?.byCity
    ?.map((item: any) => {
      const eng = item.city;
      const name = arabicRegionMap[eng as keyof typeof arabicRegionMap];
      const value = item._count?.id || 0;
      // البحث في إحداثيات المدن أولاً، ثم المناطق
      const coordinates = saudiCityCoordinates[eng as keyof typeof saudiCityCoordinates];
      
      if (!coordinates || !name) {
        console.warn(`Skipping invalid city data: ${eng} - name: ${name}, coordinates: ${coordinates}`);
        return null;
      }
      
      return { 
        city: eng,
        name, 
        value,
        lat: coordinates[0],
        lng: coordinates[1]
      };
    })
    .filter(Boolean) || [];

  // تحديد أقصى قيمة للتحجيم
  const maxValue = Math.max(...mapData.map((item: any) => item.value), 1);

  useEffect(() => {
    setMapLoaded(true);
    // Load Leaflet dynamically for creating custom icons
    if (typeof window !== 'undefined') {
      import('leaflet').then((L) => {
        (window as any).L = L.default;
        setLeafletLoaded(true);
      }).catch(() => {
        setLeafletLoaded(false);
      });
    }
  }, []);

  // Chart Data
  const inLocationBarChartData = {
    labels: inLocationsData?.map((item: any) => item.location) || [],
    datasets: [{
      label: 'نسبة الإشغال (%)',
      data: inLocationsData?.map((item: any) => item.occupancyPercentage) || [],
      backgroundColor: primaryColor,
      borderColor: primaryColor,
      borderWidth: 1,
    }],
  };

  const inLocationBarChartOptions = {
    responsive: true,
    scales: {
      y: { 
        beginAtZero: true, 
        max: 100, 
        title: { display: true, text: 'نسبة الإشغال (%)', font: { family: '"Tajawal", sans-serif', size: 14 } },
        ticks: {
          stepSize: 1, // إظهار كل نسبة حتى 1%
          precision: 1,
          callback: function(value: any) {
            return value + '%';
          }
        }
      },
      x: { grid: { display: false }, title: { display: true, text: 'الموقع', font: { family: '"Tajawal", sans-serif', size: 14 } } },
    },
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'top' as const, labels: { font: { family: '"Tajawal", sans-serif', size: 14 } } },
      tooltip: {
        enabled: true,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        titleFont: { family: '"Tajawal", sans-serif' },
        bodyFont: { family: '"Tajawal", sans-serif' },
        callbacks: {
          label: (context: any) => {
            const index = context.dataIndex;
            const item = inLocationsData[index];
            return [
              `نسبة الإشغال: ${item.occupancyPercentage}%`,
              `عدد العاملين: ${item.housedWorkersCount}`,
              `السعة الإجمالية: ${item.quantity}`,
            ];
          },
        },
      },
    },
    datasets: {
      bar: {
        maxBarThickness: 30,
        categoryPercentage: 0.5,
        barPercentage: 0.8,
      }
    },
  };

  // Chart Data for Booked Employees by Office
  const bookedEmployeesByOfficeBarChartData = {
    labels: bookedEmployeesByOfficeData?.map((item: any) => item.office) || [],
    datasets: [{
      label: 'عدد العاملات المحجوزة',
      data: bookedEmployeesByOfficeData?.map((item: any) => item.count) || [],
      backgroundColor: secondaryColor,
      borderColor: secondaryColor,
      borderWidth: 1,
    }],
  };

  const bookedEmployeesByOfficeBarChartOptions = {
    responsive: true,
    scales: {
      y: { 
        beginAtZero: true, 
        title: { display: true, text: 'عدد العاملات المحجوزة', font: { family: '"Tajawal", sans-serif', size: 14 } },
        ticks: {
          stepSize: 1,
          precision: 0,
        }
      },
      x: { 
        grid: { display: false }, 
        title: { display: true, text: 'المكتب', font: { family: '"Tajawal", sans-serif', size: 14 } } 
      },
    },
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'top' as const, labels: { font: { family: '"Tajawal", sans-serif', size: 14 } } },
      tooltip: {
        enabled: true,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        titleFont: { family: '"Tajawal", sans-serif' },
        bodyFont: { family: '"Tajawal", sans-serif' },
        callbacks: {
          label: (context: any) => {
            const index = context.dataIndex;
            const item = bookedEmployeesByOfficeData[index];
            return `عدد العاملات المحجوزة: ${item?.count || 0}`;
          },
        },
      },
    },
    datasets: {
      bar: {
        maxBarThickness: 30,
        categoryPercentage: 0.5,
        barPercentage: 0.8,
      }
    },
  };

  const donutChart1Data = {
    labels: [
      'مقبولة (مكتملة ومستلمة)',
      'مقبولة (جارية قيد الإجراء)',
      'مرفوضة',
      'ملغاة',
      'جديدة (قيد الانتظار)',
    ],
    datasets: [{
      data: [
        ordersStatsData?.delivered || 0,
        ordersStatsData?.in_progress || 0,
        ordersStatsData?.rejected || 0,
        ordersStatsData?.cancelled || 0,
        ordersStatsData?.new_order || 0,
      ],
      backgroundColor: [
        '#10b981', // أخضر زمردي للمكتملة
        '#0f766e', // تيل داكن للجارية
        '#ef4444', // أحمر للمرفوضة
        '#f59e0b', // عنبري للملغاة
        '#6366f1', // نيلي للجديدة
      ],
      borderWidth: 2,
      borderColor: '#ffffff',
    }],
  };

  const ordersConversionDonutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        callbacks: {
          label: (context: any) => {
            const label = context.label || '';
            const value = Number(context.raw || 0);
            const total = Number(ordersStatsData?.totalOrders || 1);
            const percentage = ((value / total) * 100).toFixed(1);
            return ` ${label}: ${value} طلب (${percentage}%)`;
          },
        },
      },
    },
    cutout: '70%',
  };

  const lineChart1Data = {
    labels: growthPeriod === 'year'
      ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
      : (growthData?.timeSeriesData?.labels && Array.isArray(growthData.timeSeriesData.labels))
        ? growthData.timeSeriesData.labels.map((label: string) => {
            try {
              if (!label) return '';
              const date = new Date(label);
              if (isNaN(date.getTime())) {
                return label; // إرجاع القيمة الأصلية إذا كان التاريخ غير صالح
              }
              return format(date, 'd/M');
            } catch (error) {
              console.error('Error formatting date:', label, error);
              return label || '';
            }
          })
        : [],
    datasets: [{
      data: growthData?.timeSeriesData?.data || Array(growthPeriod === 'year' ? 12 : 30).fill(0),
      borderColor: primaryColor,
      backgroundColor: 'rgba(45, 122, 122, 0.1)',
      tension: 0.4,
      fill: true,
    }],
  };

  const donutChart4Data = {
    labels: ordersStatsData?.SourcesStats
      ?.filter((item: any) => {
        const source = item.Source || 'غير محدد';
        return item.Source != null && item.Source !== undefined && item.Source !== '' && 
               (selectedSources.length === 0 || selectedSources.includes(source));
      })
      ?.map((item: any) => item.Source || 'غير محدد') || [],
    datasets: [{
      data: ordersStatsData?.SourcesStats
        ?.filter((item: any) => {
          const source = item.Source || 'غير محدد';
          return item.Source != null && item.Source !== undefined && item.Source !== '' && 
                 (selectedSources.length === 0 || selectedSources.includes(source));
        })
        ?.map((item: any) => item._count?.id || 0) || [],
      backgroundColor: [primaryColor, secondaryColor, tertiaryColor, lightColor],
      borderColor: [primaryColor, secondaryColor, tertiaryColor, lightColor],
      borderWidth: 1,
    }],
  };

  const barChart2Data = {
    labels: tasksData?.timeSeriesData?.labels?.length > 0
      ? tasksData.timeSeriesData.labels
      : ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    datasets: [
      {
        label: 'المهام المكتملة',
        data: tasksData?.timeSeriesData?.completedData?.length > 0 ? tasksData.timeSeriesData.completedData : Array(12).fill(0),
        backgroundColor: primaryColor,
        borderColor: primaryColor,
        borderWidth: 1,
      },
      {
        label: 'المهام غير المكتملة',
        data: tasksData?.timeSeriesData?.incompleteData?.length > 0 ? tasksData.timeSeriesData.incompleteData : Array(12).fill(0),
        backgroundColor: secondaryColor,
        borderColor: secondaryColor,
        borderWidth: 1,
      },
    ],
  };

  const barChart2Options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'top' as const, labels: { font: { family: '"Tajawal", sans-serif', size: 14 } } },
      tooltip: { enabled: true, backgroundColor: 'rgba(0, 0, 0, 0.8)', titleFont: { family: '"Tajawal", sans-serif' }, bodyFont: { family: '"Tajawal", sans-serif' } },
    },
    scales: {
      y: { beginAtZero: true, title: { display: true, text: 'عدد المهام', font: { family: '"Tajawal", sans-serif', size: 14 } } },
      x: { grid: { display: false }, title: { display: true, text: 'الأشهر', font: { family: '"Tajawal", sans-serif', size: 14 } } },
    },
    datasets: {
      bar: {
        maxBarThickness: 30,
        categoryPercentage: 0.5,
        barPercentage: 0.8,
      }
    },
  };

  const donutChartTasksPriorityData = {
    labels: tasksData?.priorityStats?.map((item: any) => item.priority || 'غير محدد') || ['غير محدد'],
    datasets: [{
      data: tasksData?.priorityStats?.map((item: any) => item.count) || [0],
      backgroundColor: [primaryColor, secondaryColor, tertiaryColor, lightColor],
    }],
  };

  const donutChart2Data = {
    labels: ['لديهم مستحقات', 'بدون مستحقات'],
    datasets: [{
      data: [
        receivablesData?.withReceivables || reportsData?.clientsReceivables?.withReceivables || 0, 
        receivablesData?.withoutReceivables || reportsData?.clientsReceivables?.withoutReceivables || 0
      ],
      backgroundColor: [primaryColor, secondaryColor],
    }],
  };

  const barChart3Data = {
    labels: monthlyOrdersPeriod === 'year'
      ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
      : (monthlyOrdersData?.timeSeriesData?.labels && Array.isArray(monthlyOrdersData.timeSeriesData.labels))
        ? monthlyOrdersData.timeSeriesData.labels.map((label: string) => {
            try {
              if (!label) return '';
              const date = new Date(label);
              if (isNaN(date.getTime())) {
                return label;
              }
              return format(date, 'd/M');
            } catch (error) {
              console.error('Error formatting date:', label, error);
              return label || '';
            }
          })
        : ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    datasets: [{
      data: monthlyOrdersData?.timeSeriesData?.data || growthData?.timeSeriesData?.data || Array(12).fill(0),
      backgroundColor: primaryColor,
    }],
  };

  const DEFAULT_HOUSING_REASON_ORDER = [
    'رفض الكفيل للعاملة',
    'رفض العاملة للكفيل',
    'استلام من إيواء الوزارة (سلسك -slesk)',
    'حالة مرضية',
    'حمل',
    'تغييب عن العمل (هروب )',
    'عدم استلام الكفيل للعاملة بعد الوصول',
    'نقل كفالة',
    'انتظار الترحيل',
    'لم يحدد سبب',
  ];
  const apiHousingReasons =
    housedWorkerData?.reasonStats?.map((item: { Reason?: string }) => item.Reason).filter(Boolean) ?? [];
  const reasons =
    apiHousingReasons.length > 0
      ? Array.from(
          new Set([
            ...DEFAULT_HOUSING_REASON_ORDER.filter((r: string) => apiHousingReasons.includes(r)),
            ...apiHousingReasons.filter((r: string) => !DEFAULT_HOUSING_REASON_ORDER.includes(r)),
          ])
        )
      : DEFAULT_HOUSING_REASON_ORDER.filter((r: string) => r !== 'لم يحدد سبب');

  const miniDonutData = reasons.map((reason) => {
    const reasonData = housedWorkerData?.nationalityStats?.[reason] || {};
    const total = housedWorkerData?.total || 1;
    const nationalities = Object.keys(reasonData);
    const colors = [primaryColor, secondaryColor, tertiaryColor, lightColor, '#ff6b6b', '#4ecdc4', '#95e1d3', '#f38181', '#a8e6cf', '#ffd3a5'];
    
    // جمع جميع الجنسيات في dataset واحد لدائرة واحدة
    const nationalityData = nationalities.map((country) => reasonData[country]?.count || 0);
    const nationalityLabels = nationalities;
    const nationalityColors = nationalities.map((_, i) => colors[i % colors.length]);
    
    return {
      reason,
      chartData: {
        labels: nationalityLabels,
        datasets: [{
          data: nationalityData,
          backgroundColor: nationalityColors,
          borderColor: '#ffffff',
          borderWidth: 2,
        }],
      },
      data: nationalities.map((country) => ({
        country,
        count: reasonData[country]?.count || 0,
        percentage: reasonData[country]?.percentage || 0,
      })),
    };
  });

  // إعداد بيانات الرسم البياني للجنسيات
  const nationalityTimeSeries = nationalityTrendsData?.nationalityTimeSeries || {};
  const topNationalities = Object.keys(nationalityTimeSeries);
  const colors = [primaryColor, secondaryColor, tertiaryColor, '#8B4513', '#FF6347'];
  
  // تحديد التسميات (Labels)
  const chartLabels = nationalityTrendsPeriod === 'year'
    ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
    : (nationalityTrendsData?.timeSeriesData?.labels && Array.isArray(nationalityTrendsData.timeSeriesData.labels))
      ? nationalityTrendsData.timeSeriesData.labels.map((label: string) => {
          try {
            if (!label) return '';
            const date = new Date(label);
            if (isNaN(date.getTime())) {
              return label; // إرجاع القيمة الأصلية إذا كان التاريخ غير صالح
            }
            return format(date, 'd/M');
          } catch (error) {
            console.error('Error formatting date:', label, error);
            return label || '';
          }
        })
      : [];
  
  const labelCount = chartLabels.length;
  
  const lineChart2Data = {
    labels: chartLabels,
    datasets: topNationalities.length > 0
      ? topNationalities.map((nationality, index) => {
          const data = nationalityTimeSeries[nationality] || [];
          // التأكد من أن طول البيانات يطابق طول التسميات
          const paddedData = data.length < labelCount 
            ? [...data, ...Array(labelCount - data.length).fill(0)]
            : data.slice(0, labelCount);
          
          return {
            label: nationality,
            data: paddedData,
            borderColor: colors[index % colors.length],
            backgroundColor: `${colors[index % colors.length]}20`,
            tension: 0.4,
            fill: false,
          };
        })
      : [{
          label: 'لا توجد بيانات',
          data: Array(labelCount || (nationalityTrendsPeriod === 'year' ? 12 : 30)).fill(0),
          borderColor: primaryColor,
          backgroundColor: 'rgba(45, 122, 122, 0.1)',
          tension: 0.4,
          fill: false,
        }],
  };

  const teamData = [85, 92, 78, 88, 95, 82];
  const barChart4Data = {
    labels: ['الفريق 1', 'الفريق 2', 'الفريق 3', 'الفريق 4', 'الفريق 5', 'الفريق 6'],
    datasets: [{
      data: teamData.map((v) => v + Math.random() * 10 - 5),
      backgroundColor: primaryColor,
    }],
  };

  const barChart5Data = {
    labels: ['الفريق 1', 'الفريق 2', 'الفريق 3', 'الفريق 4', 'الفريق 5', 'الفريق 6'],
    datasets: [{
      data: teamData.map((v) => v + Math.random() * 10 - 5),
      backgroundColor: primaryColor,
    }],
  };

  const groupedBarData = Array.from({ length: 3 }, () => ({
    labels: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    datasets: [
      { label: '2023', data: Array.from({ length: 12 }, () => Math.floor(Math.random() * 50) + 30), backgroundColor: primaryColor },
      { label: '2024', data: growthData?.timeSeriesData?.data || Array(12).fill(0), backgroundColor: secondaryColor },
      { label: '2025', data: Array.from({ length: 12 }, () => Math.floor(Math.random() * 50) + 50), backgroundColor: tertiaryColor },
    ],
  }));

  const lineChart34Data = Array.from({ length: 2 }, () => ({
    labels: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    datasets: [
      { label: 'الفعلي', data: growthData?.timeSeriesData?.data || Array(12).fill(0), borderColor: primaryColor, tension: 0.4 },
      { label: 'المتوقع', data: Array.from({ length: 12 }, () => Math.floor(Math.random() * 40) + 70), borderColor: secondaryColor, borderDash: [5, 5], tension: 0.4 },
    ],
  }));

  const barChart6Data = {
    labels: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس'],
    datasets: [{
      data: growthData?.timeSeriesData?.data?.slice(0, 8) || [0, 0, 0, 0, 0, 0, 0, 0],
      backgroundColor: primaryColor,
    }],
  };

  const donutChart3Data = {
    labels: ['مكتمل', 'غير مكتمل'],
    datasets: [{
      data: [tasksData?.completed || 0, tasksData?.incomplete || 0],
      backgroundColor: [primaryColor, lightColor],
    }],
  };

  const barChart7Data = {
    labels: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    datasets: [{
      data: growthData?.timeSeriesData?.data || Array(12).fill(0),
      backgroundColor: primaryColor,
    }],
  };

  // Chart options
  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: { y: { beginAtZero: true }, x: { grid: { display: false } } },
    datasets: {
      bar: {
        maxBarThickness: 30,
        categoryPercentage: 0.5,
        barPercentage: 0.8,
      }
    },
  };

  // Chart options for nationality trends (with legend)
  const nationalityTrendsOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { 
      legend: { 
        display: true,
        position: 'top' as const,
        labels: {
          usePointStyle: true,
          padding: 15,
          font: {
            size: 12
          }
        }
      } 
    },
    scales: { 
      y: { beginAtZero: true }, 
      x: { grid: { display: false } } 
    },
  };

  const donutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'left' as const } },
  };

  const miniDonutOptions = {
    responsive: true,
    maintainAspectRatio: true,
    cutout: '70%',
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
  };

  const groupedBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'top' as const } },
    scales: { y: { beginAtZero: true } },
    datasets: {
      bar: {
        maxBarThickness: 30,
        categoryPercentage: 0.5,
        barPercentage: 0.8,
      }
    },
  };

  const lineChart34Options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'top' as const } },
    scales: { y: { beginAtZero: true } },
  };

  const donutChart3Options = {
    responsive: true,
    maintainAspectRatio: true,
    plugins: { legend: { position: 'bottom' as const } },
  };

  // Table data for modals
  const ordersTableData = [
    {
      'الحالة والتصنيف': 'إجمالي الطلبات المسجلة في الفترة',
      'العدد': ordersStatsData?.totalOrders ?? 0,
      'النسبة المئوية': '100%',
      'التفصيل والوصف': 'كافة الطلبات الجديدة التي تم إنشاؤها في هذه الفترة',
    },
    {
      'الحالة والتصنيف': 'طلبات تم قبولها (إجمالي المقبولة)',
      'العدد': ordersStatsData?.accepted ?? 0,
      'النسبة المئوية': `${ordersStatsData?.rates?.acceptanceRate ?? 0}%`,
      'التفصيل والوصف': 'تمت الموافقة عليها (تشمل المعاملات الجارية والمكتملة)',
    },
    {
      'الحالة والتصنيف': '  ↳ مقبولة: مكتملة وتم الاستلام',
      'العدد': ordersStatsData?.delivered ?? 0,
      'النسبة المئوية': `${ordersStatsData?.totalOrders ? ((ordersStatsData.delivered / ordersStatsData.totalOrders) * 100).toFixed(1) : 0}%`,
      'التفصيل والوصف': 'تم استلام العاملة وإتمام العقد بنجاح',
    },
    {
      'الحالة والتصنيف': '  ↳ مقبولة: جارية قيد الإجراء',
      'العدد': ordersStatsData?.in_progress ?? 0,
      'النسبة المئوية': `${ordersStatsData?.totalOrders ? ((ordersStatsData.in_progress / ordersStatsData.totalOrders) * 100).toFixed(1) : 0}%`,
      'التفصيل والوصف': 'جارية في مراحل التأشيرة والفحص والتصاريح والربط',
    },
    {
      'الحالة والتصنيف': 'طلبات مرفوضة',
      'العدد': ordersStatsData?.rejected ?? 0,
      'النسبة المئوية': `${ordersStatsData?.rates?.rejectionRate ?? 0}%`,
      'التفصيل والوصف': 'تم رفضها من قبل الإدارة',
    },
    {
      'الحالة والتصنيف': 'طلبات ملغاة',
      'العدد': ordersStatsData?.cancelled ?? 0,
      'النسبة المئوية': `${ordersStatsData?.rates?.cancellationRate ?? 0}%`,
      'التفصيل والوصف': 'تم إلغاء العقد أو الحجز',
    },
    {
      'الحالة والتصنيف': 'طلبات جديدة (قيد الانتظار)',
      'العدد': ordersStatsData?.new_order ?? 0,
      'النسبة المئوية': `${ordersStatsData?.rates?.pendingRate ?? 0}%`,
      'التفصيل والوصف': 'لا تزال بانتظار قرار القبول أو الرفض',
    },
  ];

  const growthRateTableData = lineChart1Data.labels.map((label: string, i: number) => ({
    الفترة: label,
    العدد: lineChart1Data.datasets[0].data[i] || 0,
  }));

  const citiesTableData = mapData.map((item: any) => ({
    المدينة: item.name,
    العدد: item.value,
  }));

  const sourcesTableData = ordersStatsData?.SourcesStats
    ?.filter((item: any) => {
      const source = item.Source || 'غير محدد';
      return item.Source != null && item.Source !== undefined && item.Source !== '' && 
             (selectedSources.length === 0 || selectedSources.includes(source));
    })
    ?.map((item: any) => ({
      المصدر: item.Source || 'غير محدد',
      العدد: item._count?.id || 0,
    })) || [];

  const receivablesTableData = [
    { 
      الحالة: 'لديهم مستحقات', 
      العدد: receivablesData?.withReceivables || reportsData?.clientsReceivables?.withReceivables || 0 
    },
    { 
      الحالة: 'بدون مستحقات', 
      العدد: receivablesData?.withoutReceivables || reportsData?.clientsReceivables?.withoutReceivables || 0 
    },
  ];

  const tasksTableData = barChart2Data.labels.map((label: string, i: number) => ({
    الشهر: label,
    'المهام المكتملة': barChart2Data.datasets[0].data[i] || 0,
    'المهام غير المكتملة': barChart2Data.datasets[1].data[i] || 0,
  }));

  const tasksPriorityTableData = tasksData?.priorityStats?.map((item: any) => ({
    الأولوية: item.priority || 'غير محدد',
    العدد: item.count || 0,
  })) || [];

  const monthlyOrdersTableData = barChart3Data.labels.map((label: string, i: number) => ({
    الشهر: label,
    العدد: barChart3Data.datasets[0].data[i] || 0,
  }));

  const housedWorkersTableData = reasons.flatMap((reason) =>
    miniDonutData
      .find((d) => d.reason === reason)
      ?.data.map((d) => ({
        السبب: reason,
        الجنسية: d.country,
        العدد: d.count,
        النسبة: `${d.percentage}%`,
      })) || []
  );

  const inLocationsTableData = inLocationsData?.map((item: any) => ({
    الموقع: item.location,
    'السعة الإجمالية': item.quantity,
    'عدد العاملين': item.housedWorkersCount,
    'نسبة الإشغال': `${item.occupancyPercentage}%`,
  })) || [];

  const bookedEmployeesByOfficeTableData = bookedEmployeesByOfficeData?.map((item: any) => ({
    المكتب: item.office || 'غير محدد',
    'عدد العاملات المحجوزة': item.count || 0,
  })) || [];

  // بيانات الجنسيات الأكثر طلباً
  const trendsTableData = nationalityTrendsData?.nationalityStats?.map((stat: any) => ({
    الجنسية: stat.nationality || 'غير محدد',
    'عدد الطلبات': stat.count || 0,
  })) || [];

  const teamPerformance1TableData = barChart4Data.labels.map((label: string, i: number) => ({
    الفريق: label,
    الأداء: barChart4Data.datasets[0].data[i].toFixed(1),
  }));

  const teamPerformance2TableData = barChart5Data.labels.map((label: string, i: number) => ({
    الفريق: label,
    الأداء: barChart5Data.datasets[0].data[i].toFixed(1),
  }));

  const groupedBarTableData = groupedBarData.map((group, groupIndex) =>
    group.labels.map((label: string, i: number) => ({
      الشهر: label,
      '2023': group.datasets[0].data[i],
      '2024': group.datasets[1].data[i],
      '2025': group.datasets[2].data[i],
      المجموعة: `المجموعة ${groupIndex + 1}`,
    }))
  ).flat();

  const forecastTableData1 = lineChart34Data[0].labels.map((label: string, i: number) => ({
    الشهر: label,
    الفعلي: lineChart34Data[0].datasets[0].data[i],
    المتوقع: lineChart34Data[0].datasets[1].data[i],
  }));

  const forecastTableData2 = lineChart34Data[1].labels.map((label: string, i: number) => ({
    الشهر: label,
    الفعلي: lineChart34Data[1].datasets[0].data[i],
    المتوقع: lineChart34Data[1].datasets[1].data[i],
  }));

  const performanceOverviewTableData = barChart6Data.labels.map((label: string, i: number) => ({
    الشهر: label,
    العدد: barChart6Data.datasets[0].data[i],
  }));

  const taskCompletionTableData = [
    { الحالة: 'مكتمل', العدد: tasksData?.completed || 0 },
    { الحالة: 'غير مكتمل', العدد: tasksData?.incomplete || 0 },
  ];

  const finalReportTableData = barChart7Data.labels.map((label: string, i: number) => ({
    الشهر: label,
    العدد: barChart7Data.datasets[0].data[i],
  }));

  // Skeleton component
  const ChartSkeleton = () => (
    <SkeletonTheme baseColor="#e5e7eb" highlightColor="#f3f4f6">
      <div className="bg-white rounded-xl p-6 shadow-sm">
        <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
          <Skeleton width={80} height={20} />
          <Skeleton width={150} height={20} />
        </div>
        <Skeleton height={256} />
      </div>
    </SkeletonTheme>
  );

  const MapSkeleton = () => (
    <SkeletonTheme baseColor="#e5e7eb" highlightColor="#f3f4f6">
      <div className="bg-white rounded-xl p-6 shadow-sm">
        <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
          <Skeleton width={80} height={20} />
          <Skeleton width={150} height={20} />
        </div>
        <Skeleton height={400} />
      </div>
    </SkeletonTheme>
  );

  const KPISkeleton = () => (
    <SkeletonTheme baseColor="#e5e7eb" highlightColor="#f3f4f6">
      <div className="bg-white rounded-xl p-6 shadow-sm">
        <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
          <Skeleton width={80} height={20} />
          <Skeleton width={150} height={20} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-5">
          {Array(6).fill(0).map((_, index) => (
            <div key={index} className="text-center">
              <Skeleton circle height={128} width={128} className="mx-auto mb-2" />
              <Skeleton width={100} height={16} className="mx-auto" />
              <Skeleton width={50} height={20} className="mx-auto" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonTheme>
  );



  // Loading state
  if (loading) {
    return (
      <Layout>
        <div className="w-full min-h-screen px-4 sm:px-6 py-5" dir="rtl">
          <div className="w-full">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
              <ChartSkeleton />
              <ChartSkeleton />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
              <MapSkeleton />
              <ChartSkeleton />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
              <ChartSkeleton />
              <ChartSkeleton />
            </div>
            <ChartSkeleton />
            <KPISkeleton />
            <ChartSkeleton />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
              <ChartSkeleton />
              <ChartSkeleton />
            </div>
            {Array(3).fill(0).map((_, index) => <ChartSkeleton key={index} />)}
            <ChartSkeleton />
            <ChartSkeleton />
            <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
              <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                <Skeleton width={80} height={20} />
                <Skeleton width={150} height={20} />
              </div>
              <div className="flex flex-col md:flex-row gap-8 items-center">
                <div className="flex-2 w-full md:w-2/3">
                  <Skeleton height={256} />
                </div>
                <div className="flex-1 w-full md:w-1/3 text-center">
                  <Skeleton circle height={200} width={200} className="mx-auto" />
                </div>
              </div>
            </div>
            <ChartSkeleton />
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="w-full min-h-screen px-4 sm:px-6 py-5" dir="rtl">
        <Head>
          <title>التقارير</title>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <meta name="description" content="لوحة تحليلات بيانية" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700&display=swap" rel="stylesheet" />
          <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        </Head>

        <style jsx global>{`
          body {
            font-family: 'Tajawal', sans-serif;
          }
          #map-container {
            height: 400px;
            min-width: 310px;
            max-width: 800px;
            margin: 0 auto;
            position: relative;
            z-index: 1;
          }
          .leaflet-container {
            z-index: 1 !important;
          }
          .leaflet-pane {
            z-index: 1 !important;
          }
          .leaflet-top,
          .leaflet-bottom {
            z-index: 1 !important;
          }
          .leaflet-popup-pane {
            z-index: 2 !important;
          }
          .leaflet-tooltip-pane {
            z-index: 2 !important;
          }
          .loading {
            margin-top: 10em;
            text-align: center;
            color: gray;
          }
          .error {
            margin-top: 10em;
            text-align: center;
            color: red;
          }
          canvas {
            cursor: pointer;
          }
        `}</style>

        <div className="w-full">
          {/* إحصائيات العاملات: جنس المهنة والمهنة — الانتقال إلى قائمة العاملات مع الفلتر */}
          {/* العملاء الذين لديهم في طلبهم ملف سند لامر مرفوع مع السجل المحاسبي للطلب */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5 relative">
            <div className="flex flex-col sm:flex-row flex-wrap justify-between items-start sm:items-center gap-4 mb-4 pb-4 border-b-2 border-gray-200">
              <h3 className="text-base font-semibold text-gray-800">
                العملاء الذين لديهم ملف سند لأمر مرفوع مع السجل المحاسبي
              </h3>
            </div>
            {promissoryNotesLoading ? (
              <div className="py-8 text-center text-gray-500 text-sm">جاري التحميل...</div>
            ) : promissoryNotesClients.length === 0 ? (
              <div className="py-8 text-center text-gray-500 text-sm">
                لا يوجد عملاء يطابقون هذه المعايير.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="min-w-full divide-y divide-gray-200 text-right">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="px-6 py-3 text-sm font-medium text-gray-500">اسم العميل</th>
                      <th className="px-6 py-3 text-sm font-medium text-gray-500">رقم الهاتف</th>
                      <th className="px-6 py-3 text-sm font-medium text-gray-500">رقم الطلب</th>
                      <th className="px-6 py-3 text-sm font-medium text-gray-500">حالة الطلب</th>
                      <th className="px-6 py-3 text-sm font-medium text-gray-500">السجل المحاسبي</th>
                      <th className="px-6 py-3 text-sm font-medium text-gray-500">ملف سند الأمر</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {promissoryNotesClients.map((order, idx) => {
                      const statusTranslations: Record<string, string> = {
                        new_order: 'طلب جديد',
                        cancelled: 'ملغي',
                        received: 'تم الاستلام',
                        rejected: 'مرفوض',
                        travel_permit_issued: 'تم إصدار تصريح السفر',
                        office_link_approved: 'تم ربط المكتب',
                        foreign_labor_approved: 'موافقة العمالة الأجنبية',
                        pending_embassy: 'في انتظار السفارة',
                        agency_paid: 'تم دفع الوكالة',
                        visa_issued: 'تم إصدار التأشيرة',
                        external_office_approved: 'موافقة المكتب الخارجي',
                        embassy_approved: 'موافقة السفارة',
                        medical_check_passed: 'اجتاز الفحص الطبي',
                        pending_external_office: 'في انتظار المكتب الخارجي',
                        destinations_set: 'تم تحديد الوجهات',
                        delivered: 'تم التسليم'
                      };
                      return (
                      <tr key={idx} className="hover:bg-gray-50">
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                          {(() => {
                            const clientId = order.client?.id || order.clientID || order.NewClientId;
                            const clientName = order.client?.fullname || 'غير معروف';
                            if (clientId) {
                              return (
                                <a
                                  href={`/admin/clientdetails?id=${clientId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-teal-700 hover:text-teal-900 hover:underline font-semibold transition-colors"
                                  title="عرض ملف تفاصيل العميل"
                                >
                                  {clientName}
                                </a>
                              );
                            }
                            return clientName;
                          })()}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                          {order.client?.phonenumber || 'غير متوفر'}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-teal-600">
                          {order.isTransfer ? (
                            <a
                              href={order.link ? `${order.link}${order.link.includes('?') ? '&mode=view' : '?mode=view'}` : `/admin/AddTransactionForm?id=${order.id}&mode=view`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline font-bold text-teal-800"
                            >
                              معاملة نقل كفالة #{order.id}
                            </a>
                          ) : (
                            <a
                              href={`/admin/track_order/${order.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline"
                            >
                              طلب #{order.id}
                            </a>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                          {order.isTransfer
                            ? (order.bookingstatus || 'تم نقل الكفالة')
                            : (statusTranslations[order.bookingstatus] || order.bookingstatus || 'غير متوفر')}
                        </td>
                        <td className="px-6 py-4 text-sm text-gray-500">
                          {(() => {
                            let remainingBalance = 0;
                            let totalDebit = 0;

                            if (order.isTransfer && order.financial) {
                              remainingBalance = order.financial.remaining;
                              totalDebit = order.financial.totalCost;
                            } else {
                              const statement = order.clientAccountStatement?.[0];
                              if (!statement) return 'لا يوجد';
                              
                              if (statement.entries && statement.entries.length > 0) {
                                totalDebit = statement.entries.reduce((sum: number, entry: any) => sum + Number(entry.debit || 0), 0);
                                const totalCredit = statement.entries.reduce((sum: number, entry: any) => sum + Number(entry.credit || 0), 0);
                                remainingBalance = totalDebit - totalCredit;
                              } else {
                                remainingBalance = Number(statement.netAmount || 0);
                                totalDebit = Number(statement.totalRevenue || 0);
                              }
                            }

                            const formatNumber = (num: number) => {
                              const rounded = Math.round(Number(num || 0) * 100) / 100;
                              return rounded.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
                            };

                            const roundedRemaining = Math.round(remainingBalance * 100) / 100;

                            return (
                              <div className="flex flex-col gap-1 items-start bg-gray-50 p-2 rounded-lg border border-gray-100 min-w-[140px]">
                                {roundedRemaining <= 0 ? (
                                  <span className="text-green-600 font-bold bg-green-50 px-2 py-1 rounded w-full text-center">تم السداد بالكامل</span>
                                ) : (
                                  <>
                                    <span className="text-red-600 font-bold bg-red-50 px-2 py-1 rounded w-full text-center">
                                      المتبقي: {formatNumber(remainingBalance)}
                                    </span>
                                    <span className="text-gray-400 text-xs mt-1 w-full text-center">
                                      الإجمالي: {formatNumber(totalDebit)}
                                    </span>
                                  </>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-teal-600">
                          <a href={order.orderDocument} target="_blank" rel="noopener noreferrer" className="hover:underline">
                            عرض الملف
                          </a>
                        </td>
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Row 1: إحصائيات الطلبات ومعدل النمو */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
            {/* بطاقة مسار ومصير الطلبات الجديدة */}
            <div className="bg-white rounded-xl p-6 shadow-sm flex flex-col justify-between">
              <div>
                {/* الرأس والفلاتر */}
                <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 mb-5 pb-4 border-b border-gray-200">
                  <div className="flex flex-col items-start text-right">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-gray-800">مسار ومصير الطلبات الجديدة</h3>
                      <span className="bg-teal-50 text-teal-700 text-xs px-2.5 py-0.5 rounded-full font-bold">
                        أين تذهب الطلبات؟
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      إحصائية تحويل الطلبات الواردة (كم قُبل، كم رُفض، كم أُلغي، وكم اكتمل)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* اختيار الفترة */}
                    <div className="relative">
                      <select
                        value={ordersPeriod}
                        onChange={(e) => setOrdersPeriod(e.target.value)}
                        className="appearance-none bg-gray-50 hover:bg-gray-100 text-gray-800 py-1.5 pr-3 pl-8 rounded-lg text-xs border border-gray-200 focus:outline-none focus:border-teal-700 cursor-pointer font-medium transition-colors"
                        dir="rtl"
                      >
                        <option value="month">شهري</option>
                        <option value="week">أسبوعي</option>
                        <option value="year">سنوي</option>
                        <option value="all">كل الأوقات</option>
                        <option value="custom">مخصص</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 pointer-events-none text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    </div>

                    {ordersPeriod === 'month' && (
                      <div className="relative">
                        <select
                          value={ordersMonthSelection}
                          onChange={(e) => setOrdersMonthSelection(e.target.value)}
                          className="appearance-none bg-gray-50 hover:bg-gray-100 text-gray-800 py-1.5 pr-3 pl-8 rounded-lg text-xs border border-gray-200 focus:outline-none focus:border-teal-700 cursor-pointer font-medium transition-colors"
                          dir="rtl"
                        >
                          <option value="current">الشهر الحالي</option>
                          <option value="previous">الشهر السابق</option>
                          <option value="last30">آخر 30 يوم</option>
                        </select>
                        <ChevronDown className="w-3.5 h-3.5 pointer-events-none text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      </div>
                    )}

                    {ordersPeriod === 'custom' && (
                      <div className="flex items-center gap-1">
                        <input
                          type="date"
                          value={ordersStartDate}
                          onChange={(e) => setOrdersStartDate(e.target.value)}
                          className="border border-gray-200 bg-gray-50 rounded-lg px-2 py-1 text-xs text-gray-700 focus:outline-none focus:border-teal-700"
                        />
                        <span className="text-xs text-gray-400">-</span>
                        <input
                          type="date"
                          value={ordersEndDate}
                          onChange={(e) => setOrdersEndDate(e.target.value)}
                          className="border border-gray-200 bg-gray-50 rounded-lg px-2 py-1 text-xs text-gray-700 focus:outline-none focus:border-teal-700"
                        />
                      </div>
                    )}

                    <button
                      onClick={() => openModal('إحصائيات مسار ومصير الطلبات الجديدة', ['الحالة والتصنيف', 'العدد', 'النسبة المئوية', 'التفصيل والوصف'], ordersTableData)}
                      className="bg-teal-800 hover:bg-teal-900 text-white px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shadow-sm"
                    >
                      عرض الجدول
                    </button>
                  </div>
                </div>

                {/* بطاقات الإحصائيات السريعة */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4">
                  {/* إجمالي الوارد */}
                  <div className="bg-gray-50 border border-gray-200/70 rounded-xl p-2.5 text-right">
                    <span className="text-[11px] font-medium text-gray-500 block">إجمالي الوارد</span>
                    <span className="text-lg font-bold text-gray-900 block mt-0.5">{ordersStatsData?.totalOrders ?? 0}</span>
                    <span className="text-[10px] text-gray-400">100% من الطلبات</span>
                  </div>

                  {/* المقبولة */}
                  <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-xl p-2.5 text-right">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-emerald-800">تم القبول</span>
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-bold">
                        {ordersStatsData?.rates?.acceptanceRate ?? 0}%
                      </span>
                    </div>
                    <span className="text-lg font-bold text-emerald-700 block mt-0.5">{ordersStatsData?.accepted ?? 0}</span>
                    <span className="text-[10px] text-emerald-600">
                      {ordersStatsData?.delivered ?? 0} مكتمل • {ordersStatsData?.in_progress ?? 0} جاري
                    </span>
                  </div>

                  {/* المرفوضة */}
                  <div className="bg-rose-50/70 border border-rose-200/70 rounded-xl p-2.5 text-right">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-rose-800">مرفوضة</span>
                      <span className="text-[10px] bg-rose-100 text-rose-800 px-1.5 py-0.2 rounded font-bold">
                        {ordersStatsData?.rates?.rejectionRate ?? 0}%
                      </span>
                    </div>
                    <span className="text-lg font-bold text-rose-700 block mt-0.5">{ordersStatsData?.rejected ?? 0}</span>
                    <span className="text-[10px] text-rose-600">رُفضت من الإدارة</span>
                  </div>

                  {/* الملغاة */}
                  <div className="bg-amber-50/70 border border-amber-200/70 rounded-xl p-2.5 text-right">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-amber-800">ملغاة</span>
                      <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded font-bold">
                        {ordersStatsData?.rates?.cancellationRate ?? 0}%
                      </span>
                    </div>
                    <span className="text-lg font-bold text-amber-700 block mt-0.5">{ordersStatsData?.cancelled ?? 0}</span>
                    <span className="text-[10px] text-amber-600">إلغاء حجز أو عقد</span>
                  </div>

                  {/* قيد الانتظار */}
                  <div className="bg-indigo-50/70 border border-indigo-200/70 rounded-xl p-2.5 text-right col-span-2 sm:col-span-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-indigo-800">قيد الانتظار</span>
                      <span className="text-[10px] bg-indigo-100 text-indigo-800 px-1.5 py-0.2 rounded font-bold">
                        {ordersStatsData?.rates?.pendingRate ?? 0}%
                      </span>
                    </div>
                    <span className="text-lg font-bold text-indigo-700 block mt-0.5">{ordersStatsData?.new_order ?? 0}</span>
                    <span className="text-[10px] text-indigo-600">جديدة بانتظار القرار</span>
                  </div>
                </div>

                {/* شريط التوزيع البصري */}
                <div className="mb-4 bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="flex justify-between items-center text-xs mb-1.5 font-medium text-gray-700">
                    <span>شريط مسار وتوزيع الطلبات:</span>
                    <span className="text-emerald-700 font-bold text-[11px]">
                      معدل القبول: {ordersStatsData?.rates?.acceptanceRate ?? 0}%
                    </span>
                  </div>
                  <div className="h-3 w-full bg-gray-200 rounded-full overflow-hidden flex" dir="ltr">
                    {/* مكتملة */}
                    {(ordersStatsData?.delivered ?? 0) > 0 && (
                      <div
                        style={{ width: `${(ordersStatsData.delivered / (ordersStatsData.totalOrders || 1)) * 100}%` }}
                        className="bg-emerald-500 h-full transition-all duration-500"
                        title={`مكتملة ومستلمة: ${ordersStatsData.delivered}`}
                      />
                    )}
                    {/* قيد الإجراء */}
                    {(ordersStatsData?.in_progress ?? 0) > 0 && (
                      <div
                        style={{ width: `${(ordersStatsData.in_progress / (ordersStatsData.totalOrders || 1)) * 100}%` }}
                        className="bg-teal-700 h-full transition-all duration-500"
                        title={`جارية قيد الإجراء: ${ordersStatsData.in_progress}`}
                      />
                    )}
                    {/* مرفوضة */}
                    {(ordersStatsData?.rejected ?? 0) > 0 && (
                      <div
                        style={{ width: `${(ordersStatsData.rejected / (ordersStatsData.totalOrders || 1)) * 100}%` }}
                        className="bg-rose-500 h-full transition-all duration-500"
                        title={`مرفوضة: ${ordersStatsData.rejected}`}
                      />
                    )}
                    {/* ملغاة */}
                    {(ordersStatsData?.cancelled ?? 0) > 0 && (
                      <div
                        style={{ width: `${(ordersStatsData.cancelled / (ordersStatsData.totalOrders || 1)) * 100}%` }}
                        className="bg-amber-500 h-full transition-all duration-500"
                        title={`ملغاة: ${ordersStatsData.cancelled}`}
                      />
                    )}
                    {/* قيد الانتظار */}
                    {(ordersStatsData?.new_order ?? 0) > 0 && (
                      <div
                        style={{ width: `${(ordersStatsData.new_order / (ordersStatsData.totalOrders || 1)) * 100}%` }}
                        className="bg-indigo-500 h-full transition-all duration-500"
                        title={`جديدة قيد الانتظار: ${ordersStatsData.new_order}`}
                      />
                    )}
                  </div>
                </div>

                {/* الرسم البياني وقائمة التفاصيل التفاعلية */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                  <div className="relative h-56 flex items-center justify-center">
                    <Doughnut data={donutChart1Data} options={ordersConversionDonutOptions} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-2xl font-black text-gray-800">{ordersStatsData?.totalOrders ?? 0}</span>
                      <span className="text-[11px] text-gray-500 font-medium">طلب وارد</span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-right">
                    {/* مقبولة: مكتملة */}
                    <div
                      onClick={() => router.push('/admin/endedorders')}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-emerald-50/50 cursor-pointer border border-gray-100 hover:border-emerald-200 transition-all text-xs"
                      title="انقر للانتقال للطلبات المكتملة"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 flex-shrink-0" />
                        <span className="font-semibold text-gray-800">مقبولة (مكتملة ومستلمة)</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-bold text-gray-900">
                        <span>{ordersStatsData?.delivered ?? 0}</span>
                        <span className="text-[11px] text-gray-400 font-normal">
                          ({ordersStatsData?.totalOrders ? ((ordersStatsData.delivered / ordersStatsData.totalOrders) * 100).toFixed(1) : 0}%)
                        </span>
                      </div>
                    </div>

                    {/* مقبولة: جارية قيد الإجراء */}
                    <div
                      onClick={() => router.push('/admin/currentorderstest')}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-teal-50/50 cursor-pointer border border-gray-100 hover:border-teal-200 transition-all text-xs"
                      title="انقر للانتقال لطلبات قيد الإجراء"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-teal-700 flex-shrink-0" />
                        <span className="font-semibold text-gray-800">مقبولة (جارية قيد الإجراء)</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-bold text-gray-900">
                        <span>{ordersStatsData?.in_progress ?? 0}</span>
                        <span className="text-[11px] text-gray-400 font-normal">
                          ({ordersStatsData?.totalOrders ? ((ordersStatsData.in_progress / ordersStatsData.totalOrders) * 100).toFixed(1) : 0}%)
                        </span>
                      </div>
                    </div>

                    {/* مرفوضة */}
                    <div
                      onClick={() => router.push('/admin/rejectedorders')}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-rose-50/50 cursor-pointer border border-gray-100 hover:border-rose-200 transition-all text-xs"
                      title="انقر للانتقال للطلبات المرفوضة"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 flex-shrink-0" />
                        <span className="font-semibold text-gray-800">طلبات مرفوضة</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-bold text-rose-700">
                        <span>{ordersStatsData?.rejected ?? 0}</span>
                        <span className="text-[11px] text-gray-400 font-normal">
                          ({ordersStatsData?.rates?.rejectionRate ?? 0}%)
                        </span>
                      </div>
                    </div>

                    {/* ملغاة */}
                    <div
                      onClick={() => router.push('/admin/cancelledcontracts')}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-amber-50/50 cursor-pointer border border-gray-100 hover:border-amber-200 transition-all text-xs"
                      title="انقر للانتقال للطلبات الملغاة"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 flex-shrink-0" />
                        <span className="font-semibold text-gray-800">طلبات ملغاة</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-bold text-amber-700">
                        <span>{ordersStatsData?.cancelled ?? 0}</span>
                        <span className="text-[11px] text-gray-400 font-normal">
                          ({ordersStatsData?.rates?.cancellationRate ?? 0}%)
                        </span>
                      </div>
                    </div>

                    {/* جديدة قيد الانتظار */}
                    <div
                      onClick={() => router.push('/admin/neworders')}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-indigo-50/50 cursor-pointer border border-gray-100 hover:border-indigo-200 transition-all text-xs"
                      title="انقر للانتقال للطلبات الجديدة"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 flex-shrink-0" />
                        <span className="font-semibold text-gray-800">جديدة (قيد الانتظار)</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-bold text-indigo-700">
                        <span>{ordersStatsData?.new_order ?? 0}</span>
                        <span className="text-[11px] text-gray-400 font-normal">
                          ({ordersStatsData?.rates?.pendingRate ?? 0}%)
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                <div className="flex items-center gap-4">
                  <select
                    value={growthPeriod}
                    onChange={(e) => setGrowthPeriod(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm"
                  >
                    <option value="week">أسبوعي</option>
                    <option value="month">شهري</option>
                    <option value="year">سنوي</option>
                    <option value="custom">مخصص</option>
                  </select>
                  {growthPeriod === 'month' && (
                    <select
                      value={growthMonthSelection}
                      onChange={(e) => setGrowthMonthSelection(e.target.value)}
                      className="bg-white text-black py-1 rounded text-sm border"
                    >
                      <option value="current">الشهر الحالي</option>
                      <option value="previous">الشهر السابق</option>
                    </select>
                  )}
                  {growthPeriod === 'custom' && (
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={growthStartDate}
                        onChange={(e) => setGrowthStartDate(e.target.value)}
                        className="border rounded px-2 py-1"
                      />
                      <input
                        type="date"
                        value={growthEndDate}
                        onChange={(e) => setGrowthEndDate(e.target.value)}
                        className="border rounded px-2 py-1"
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <h3 className="text-base font-semibold text-gray-800">
                    {growthPeriod === 'week' ? 'معدل النمو الأسبوعي' : growthPeriod === 'month' ? 'معدل النمو اليومي' : growthPeriod === 'custom' ? 'معدل النمو للفترة' : 'معدل النمو الشهري'}
                  </h3>
                  <button
                    onClick={() => openModal('معدل النمو', ['الفترة', 'العدد'], growthRateTableData)}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                </div>
              </div>
              <div className="relative h-64">
                <Line data={lineChart1Data} options={commonOptions} />
              </div>
            </div>
          </div>

          {/* Row 2: الخريطة وتوزيع المصادر */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                  <h3 className="text-base font-semibold text-gray-800">إحصائيات المدن\المصادر</h3>

                <div className="flex items-center gap-4">
                  <button
                    onClick={() => openModal('إحصائيات المدن', ['المدينة', 'العدد'], citiesTableData)}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                </div>
              </div>
              <p className="text-gray-600 text-sm mb-5">
                خريطة تفاعلية للمملكة العربية السعودية توضح عدد العملاء حسب المنطقة.
              </p>
              {mapLoaded && mapData.length > 0 ? (
                <div style={{ height: '400px', width: '100%', borderRadius: '8px', overflow: 'hidden' }}>
                  <MapContainer
                    {...({
                      center: [24.0, 45.0],
                      zoom: 6,
                      style: { height: '100%', width: '100%' },
                      scrollWheelZoom: false,
                    } as any)}
                  >
                    <TileLayer
                      {...({
                        url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
                        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
                      } as any)}
                    />
                    {mapData.map((region: any, index: number) => {
                      const radius = Math.max(15, (region.value / maxValue) * 30);
                      const color = region.value > maxValue * 0.7 ? '#134E4A' : 
                                   region.value > maxValue * 0.4 ? '#14B8A6' : 
                                   '#5EEAD4';
                      
                      // Convert hex color to rgba with opacity
                      const hexToRgba = (hex: string, opacity: number) => {
                        const r = parseInt(hex.slice(1, 3), 16);
                        const g = parseInt(hex.slice(3, 5), 16);
                        const b = parseInt(hex.slice(5, 7), 16);
                        return `rgba(${r}, ${g}, ${b}, ${opacity})`;
                      };
                      
                      // Create custom icon with circle and number inside
                      const createCircleIcon = (count: number, fillColor: string, circleRadius: number) => {
                        if (leafletLoaded && typeof window !== 'undefined' && (window as any).L) {
                          const L = (window as any).L;
                          const size = circleRadius * 2;
                          const backgroundColor = hexToRgba(fillColor, 0.7); // 70% opacity
                          return L.divIcon({
                            className: 'custom-circle-marker',
                            html: `<div style="
                              width: ${size}px;
                              height: ${size}px;
                              border-radius: 50%;
                              background-color: ${backgroundColor};
                              display: flex;
                              align-items: center;
                              justify-content: center;
                              font-family: 'Tajawal', sans-serif;
                              font-size: ${Math.max(12, circleRadius * 0.5)}px;
                              font-weight: 700;
                              color: #ffffff;
                              text-shadow: 0 1px 2px rgba(0,0,0,0.3);
                              cursor: pointer;
                              box-shadow: 0 2px 4px rgba(0,0,0,0.3);
                            ">${count}</div>`,
                            iconSize: [size, size],
                            iconAnchor: [size / 2, size / 2],
                          });
                        }
                        return null;
                      };
                      
                      return (
                        leafletLoaded && createCircleIcon(region.value, color, radius) && (
                          <Marker
                            key={index}
                            position={[region.lat, region.lng]}
                            icon={createCircleIcon(region.value, color, radius)}
                            {...({
                              eventHandlers: {
                                click: () => {
                                  router.push(`/admin/clients?city=${encodeURIComponent(region.city)}`);
                                },
                              },
                            } as any)}
                          >
                            <Popup>
                              <div style={{ fontFamily: '"Tajawal", sans-serif', textAlign: 'right', direction: 'rtl' }}>
                                <strong>{region.name}</strong>
                                <br />
                                عدد العملاء: {region.value}
                              </div>
                            </Popup>
                            <LeafletTooltip
                              {...({
                                direction: "top",
                                offset: [0, -10],
                                opacity: 0.95,
                                permanent: false,
                              } as any)}
                            >
                              <div style={{ fontFamily: '"Tajawal", sans-serif', textAlign: 'right', direction: 'rtl' }}>
                                <strong>{region.name}</strong>
                              </div>
                            </LeafletTooltip>
                          </Marker>
                        )
                      );
                    })}
                  </MapContainer>
                </div>
              ) : (
                <div className="loading">جاري تحميل الخريطة...</div>
              )}
            </div>
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                <div className="flex items-center gap-4">
                  <h3 className="text-base font-semibold text-gray-800">توزيع العملاء حسب المصدر</h3>
                
                  <div className="w-64">
                    <Select
                      isMulti
                      options={availableSources.map((source: any) => ({ value: source, label: source }))}
                      value={selectedSources.map((source: any) => ({ value: source, label: source }))}
                      onChange={(selected: any) => {
                        setSelectedSources(selected ? selected.map((item: any) => item.value) : []);
                      }}
                      placeholder="اختر المصادر"
                      className="text-right"
                      styles={{
                        control: (base: any) => ({
                          ...base,
                          backgroundColor: '#F9FAFB',
                          borderColor: '#D1D5DB',
                          textAlign: 'right',
                          paddingRight: '0.5rem',
                        }),
                        menu: (base: any) => ({
                          ...base,
                          textAlign: 'right',
                        }),
                        multiValue: (base: any) => ({
                          ...base,
                          direction: 'rtl',
                        }),
                        multiValueLabel: (base: any) => ({
                          ...base,
                          textAlign: 'right',
                        }),
                      }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <button
                    onClick={() => openModal('توزيع العملاء حسب المصدر', ['المصدر', 'العدد'], sourcesTableData)}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                </div>
              </div>
              <div className="relative h-[500px]">
                <Bar data={donutChart4Data} options={{ 
                  responsive: true, 
                  maintainAspectRatio: false,
                  datasets: {
                    bar: {
                      maxBarThickness: 30,
                      categoryPercentage: 0.5,
                      barPercentage: 0.8,
                    }
                  },
                  onHover: (event, elements) => {
                    const target = event.native?.target as HTMLElement;
                    if (target) {
                      target.style.cursor = elements.length > 0 ? 'pointer' : 'default';
                    }
                  },
                  onClick: (event, elements) => {
                    if (elements.length > 0) {
                      const element = elements[0];
                      const index = element.index;
                      const source = donutChart4Data.labels[index];
                      if (source) {
                        handleSourceClick(source);
                      }
                    }
                  },
                  plugins: {
                    legend: {
                      display: false,
                    },
                    tooltip: {
                      enabled: true,
                      backgroundColor: 'rgba(0, 0, 0, 0.8)',
                      titleFont: { family: '"Tajawal", sans-serif' },
                      bodyFont: { family: '"Tajawal", sans-serif' },
                      callbacks: {
                        title: (context: any) => {
                          return context[0].label || 'المصدر';
                        },
                        label: (context: any) => {
                          return `عدد العملاء: ${context.parsed.y}`;
                        }
                      }
                    }
                  },
                  scales: { 
                    y: { 
                      beginAtZero: true,
                      title: {
                        display: true,
                        text: 'عدد العملاء',
                        font: { family: '"Tajawal", sans-serif', size: 14 }
                      }
                    },
                    x: {
                      grid: { display: false },
                      title: {
                        display: true,
                        text: 'المصدر',
                        font: { family: '"Tajawal", sans-serif', size: 14 }
                      }
                    }
                  } 
                }} />
              </div>
            </div>
          </div>

          {/* Row 3: توزيع المستحقات وإحصائيات المهام */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                  <h3 className="text-base font-semibold text-gray-800">توزيع المستحقات</h3>

                <div className="flex items-center gap-4">
                  <select
                    value={receivablesPeriod}
                    onChange={(e) => setReceivablesPeriod(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="week">أسبوعي</option>
                    <option value="month">شهري</option>
                    <option value="year">سنوي</option>
                    <option value="custom">مخصص</option>
                  </select>
                  {receivablesPeriod === 'month' && (
                    <select
                      value={receivablesMonthSelection}
                      onChange={(e) => setReceivablesMonthSelection(e.target.value)}
                      className="bg-white text-black py-1 rounded text-sm border"
                    >
                      <option value="current">الشهر الحالي</option>
                      <option value="previous">الشهر السابق</option>
                    </select>
                  )}
                  {receivablesPeriod === 'custom' && (
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={receivablesStartDate}
                        onChange={(e) => setReceivablesStartDate(e.target.value)}
                        className="border rounded px-2 py-1 text-sm"
                      />
                      <input
                        type="date"
                        value={receivablesEndDate}
                        onChange={(e) => setReceivablesEndDate(e.target.value)}
                        className="border rounded px-2 py-1 text-sm"
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <button
                    onClick={() => openModal('توزيع المستحقات', ['الحالة', 'العدد'], receivablesTableData)}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                </div>
              </div>
              <div className="relative h-64">
                <Doughnut data={donutChart2Data} options={donutOptions} />
              </div>
            </div>
            <div className="bg-white rounded-xl p-6 shadow-sm">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                  <h3 className="text-base font-semibold text-gray-800">إحصائيات المهام</h3>

                <div className="flex items-center gap-4">
                  <select
                    value={tasksPeriod}
                    onChange={(e) => setTasksPeriod(e.target.value)}
                    className="bg-white text-black  py-1 rounded text-sm"
                  >
                    <option value="week">أسبوعي</option>
                    <option value="month">شهري</option>
                    <option value="year">سنوي</option>
                    <option value="custom">مخصص</option>
                  </select>
                  {tasksPeriod === 'custom' && (
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={tasksStartDate}
                        onChange={(e) => setTasksStartDate(e.target.value)}
                        className="border rounded px-2 py-1 text-sm"
                      />
                      <input
                        type="date"
                        value={tasksEndDate}
                        onChange={(e) => setTasksEndDate(e.target.value)}
                        className="border rounded px-2 py-1 text-sm"
                      />
                    </div>
                  )}
                  {tasksPeriod === 'month' && (
                    <select
                      value={tasksMonthSelection}
                      onChange={(e) => setTasksMonthSelection(e.target.value)}
                      className="bg-white text-black py-1 rounded text-sm border"
                    >
                      <option value="current">الشهر الحالي</option>
                      <option value="previous">الشهر السابق</option>
                    </select>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <button
                    onClick={() => openModal('إحصائيات المهام', ['الشهر', 'المهام المكتملة', 'المهام غير المكتملة'], tasksTableData)}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                </div>
              </div>
              <div className="relative h-64">
                {tasksData?.timeSeriesData?.labels?.length > 0 ? (
                  <Bar data={barChart2Data} options={barChart2Options} />
                ) : (
                  <div className="text-center text-gray-500">لا توجد بيانات مهام متاحة لهذه الفترة.</div>
                )}
              </div>
            </div>
          </div>

          {/* Row 4: الطلبات حسب الشهر */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <h3 className="text-base font-semibold text-gray-800">الطلبات حسب الشهر</h3>

              <div className="flex items-center gap-4">
                <select
                  value={monthlyOrdersPeriod}
                  onChange={(e) => setMonthlyOrdersPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {monthlyOrdersPeriod === 'month' && (
                  <select
                    value={monthlyOrdersMonthSelection}
                    onChange={(e) => setMonthlyOrdersMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {monthlyOrdersPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={monthlyOrdersStartDate}
                      onChange={(e) => setMonthlyOrdersStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={monthlyOrdersEndDate}
                      onChange={(e) => setMonthlyOrdersEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4">
                <button
                  onClick={() => openModal('الطلبات حسب الشهر', ['الشهر', 'العدد'], monthlyOrdersTableData)}
                  className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                >
                  عرض الجدول
                </button>
              </div>
            </div>
            <div className="relative h-80">
              <Bar data={barChart3Data} options={commonOptions} />
            </div>
          </div>

          {/* Row 5: إحصائيات التسكين حسب الجنسية */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                <h3 className="text-base font-semibold text-gray-800">إحصائيات التسكين حسب الجنسية</h3>

              <div className="flex items-center gap-4">
                <button
                  onClick={() => openModal('إحصائيات التسكين حسب الجنسية', ['السبب', 'الجنسية', 'العدد', 'النسبة'], housedWorkersTableData)}
                  className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                >
                  عرض الجدول
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-5">
              {miniDonutData.map((item, index) => (
                <div key={index} className="text-center">
                  <div className="w-40 h-40 mx-auto mb-2">
                    {item.chartData.labels.length > 0 ? (
                      <Doughnut
                        data={item.chartData}
                        options={{
                          responsive: true,
                          maintainAspectRatio: true,
                          onHover: (event, elements) => {
                            if (elements.length > 0) {
                              (event.native?.target as HTMLElement)?.style && ((event.native?.target as HTMLElement).style.cursor = 'pointer');
                            }
                          },
                          onClick: (event, elements) => {
                            if (elements.length > 0) {
                              const element = elements[0];
                              const index = element.index;
                              const nationality = item.chartData.labels[index];
                              if (nationality) {
                                handleNationalityClick(nationality);
                              }
                            }
                          },
                          plugins: {
                            legend: {
                              display: true,
                              position: 'bottom' as const,
                              labels: {
                                font: { family: '"Tajawal", sans-serif', size: 11 },
                                padding: 8,
                                boxWidth: 12,
                                boxHeight: 12,
                              },
                            },
                            tooltip: {
                              enabled: true,
                              backgroundColor: 'rgba(0, 0, 0, 0.8)',
                              titleFont: { family: '"Tajawal", sans-serif' },
                              bodyFont: { family: '"Tajawal", sans-serif' },
                              callbacks: {
                                label: (context: any) => {
                                  const label = context.label || '';
                                  const value = context.parsed || 0;
                                  const total = item.data.reduce((sum, d) => sum + d.count, 0);
                                  const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
                                  return `${label}: ${value} (${percentage}%)`;
                                },
                              },
                            },
                          },
                        }}
                      />
                    ) : (
                      <div className="text-sm text-gray-500 pt-16">لا توجد بيانات</div>
                    )}
                  </div>
                  <div className="text-sm text-gray-500 font-semibold mb-2">{item.reason}</div>
                  {item.data.length > 0 ? (
                    item.data.map((d, i) => (
                      <div key={i} className="text-xs text-gray-800">
                        {d.country}: {d.percentage}% ({d.count})
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-gray-500">لا توجد بيانات</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Row 6: إحصائيات الإعاشة */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <span className="bg-teal-800 text-white px-3 py-1 rounded text-sm">إعاشة</span>
              <div className="flex items-center gap-4">
                <h3 className="text-base font-semibold text-gray-800">إحصائيات الإعاشة</h3>
                <button
                  onClick={() => openModal('إحصائيات الإعاشة', ['الموقع', 'السعة الإجمالية', 'عدد العاملين', 'نسبة الإشغال'], inLocationsTableData)}
                  className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                >
                  عرض الجدول
                </button>
              </div>
            </div>
            <div className="relative h-64">
              {inLocationsData?.length > 0 ? (
                <Bar data={inLocationBarChartData} options={inLocationBarChartOptions} />
              ) : (
                <div className="text-center text-gray-500">لا توجد بيانات إعاشة متاحة.</div>
              )}
            </div>
          </div>

          {/* Row 6.5: إحصائيات العاملات المحجوزة حسب المكتب */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
                <h3 className="text-base font-semibold text-gray-800">عدد العاملات المحجوزة لكل مكتب</h3>

              <div className="flex items-center gap-4">
                <select
                  value={bookedEmployeesByOfficePeriod}
                  onChange={(e) => setBookedEmployeesByOfficePeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {bookedEmployeesByOfficePeriod === 'month' && (
                  <select
                    value={bookedEmployeesByOfficeMonthSelection}
                    onChange={(e) => setBookedEmployeesByOfficeMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {bookedEmployeesByOfficePeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={bookedEmployeesByOfficeStartDate}
                      onChange={(e) => setBookedEmployeesByOfficeStartDate(e.target.value)}
                      className="border rounded px-2 py-1"
                    />
                    <input
                      type="date"
                      value={bookedEmployeesByOfficeEndDate}
                      onChange={(e) => setBookedEmployeesByOfficeEndDate(e.target.value)}
                      className="border rounded px-2 py-1"
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4">
                <button
                  onClick={() => openModal('عدد العاملات المحجوزة لكل مكتب', ['المكتب', 'عدد العاملات المحجوزة'], bookedEmployeesByOfficeTableData)}
                  className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                >
                  عرض الجدول
                </button>
              </div>
            </div>
            <div className="relative h-64">
              {bookedEmployeesByOfficeData?.length > 0 ? (
                <Bar data={bookedEmployeesByOfficeBarChartData} options={bookedEmployeesByOfficeBarChartOptions} />
              ) : (
                <div className="text-center text-gray-500">لا توجد بيانات متاحة.</div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <h3 className="text-base font-semibold text-gray-800">جنسيات العاملات الأكثر طلباً</h3>

              <div className="flex items-center gap-4">
                <select
                  value={nationalityTrendsPeriod}
                  onChange={(e) => setNationalityTrendsPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {nationalityTrendsPeriod === 'month' && (
                  <select
                    value={nationalityTrendsMonthSelection}
                    onChange={(e) => setNationalityTrendsMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {nationalityTrendsPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={nationalityTrendsStartDate}
                      onChange={(e) => setNationalityTrendsStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={nationalityTrendsEndDate}
                      onChange={(e) => setNationalityTrendsEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
                <button
                  onClick={() => openModal('جنسيات العاملات الأكثر طلباً', ['الجنسية', 'عدد الطلبات'], trendsTableData)}
                  className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                >
                  عرض الجدول
                </button>
              </div>
            </div>
            <div className="relative h-80">
              <Line data={lineChart2Data} options={nationalityTrendsOptions} />
            </div>
          </div>

          {/* Row 8: أداء الموظفين */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
            {/* النصف الأول: إحصائيات المهام */}
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <h3 className="text-base font-semibold text-gray-800">إحصائيات المهام لكل موظف</h3>

                <div className="flex items-center gap-4">
                  <select
                    value={employeePerformancePeriod}
                    onChange={(e) => setEmployeePerformancePeriod(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm"
                  >
                    <option value="week">أسبوعي</option>
                    <option value="month">شهري</option>
                    <option value="year">سنوي</option>
                    <option value="custom">مخصص</option>
                  </select>
                  {employeePerformancePeriod === 'month' && (
                    <select
                      value={employeePerformanceMonthSelection}
                      onChange={(e) => setEmployeePerformanceMonthSelection(e.target.value)}
                      className="bg-white text-black py-1 rounded text-sm border"
                    >
                      <option value="current">الشهر الحالي</option>
                      <option value="previous">الشهر السابق</option>
                    </select>
                  )}
                  {employeePerformancePeriod === 'custom' && (
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={employeePerformanceStartDate}
                        onChange={(e) => setEmployeePerformanceStartDate(e.target.value)}
                        className="border rounded px-2 py-1"
                      />
                      <input
                        type="date"
                        value={employeePerformanceEndDate}
                        onChange={(e) => setEmployeePerformanceEndDate(e.target.value)}
                        className="border rounded px-2 py-1"
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  {employeePerformanceData?.employees && employeePerformanceData.employees.length > 0 && (
                    <button
                      onClick={() => {
                        const tableData = employeePerformanceData.employees.map((emp: any) => ({
                          الموظف: emp.employeeName,
                          'مكتملة': emp.tasks.completed,
                          'معلقة': emp.tasks.pending,
                          'إجمالي': emp.tasks.total,
                          'أنشأها': emp.tasks.created,
                        }));
                        openModal('إحصائيات المهام لكل موظف', ['الموظف', 'مكتملة', 'معلقة', 'إجمالي', 'أنشأها'], tableData);
                      }}
                      className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                    >
                      عرض الجدول
                    </button>
                  )}
                </div>
              </div>
              <div className="relative h-64">
                {employeePerformanceData?.employees && employeePerformanceData.employees.length > 0 ? (
                  <Bar 
                    data={{
                      labels: employeePerformanceData.employees.map((emp: any) => emp.employeeName),
                      datasets: [
                        {
                          label: 'مكتملة',
                          data: employeePerformanceData.employees.map((emp: any) => emp.tasks.completed),
                          backgroundColor: primaryColor,
                          borderColor: primaryColor,
                          borderWidth: 1,
                        },
                        {
                          label: 'معلقة',
                          data: employeePerformanceData.employees.map((emp: any) => emp.tasks.pending),
                          backgroundColor: secondaryColor,
                          borderColor: secondaryColor,
                          borderWidth: 1,
                        },
                      ],
                    }} 
                    options={{
                      ...commonOptions,
                      plugins: {
                        ...commonOptions.plugins,
                        legend: {
                          display: true,
                          position: 'top' as const,
                          labels: {
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          }
                        },
                        tooltip: {
                          enabled: true,
                          backgroundColor: 'rgba(0, 0, 0, 0.8)',
                          titleFont: { family: '"Tajawal", sans-serif' },
                          bodyFont: { family: '"Tajawal", sans-serif' },
                        },
                      },
                      scales: {
                        y: { 
                          beginAtZero: true,
                          title: {
                            display: true,
                            text: 'عدد المهام',
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          }
                        },
                        x: {
                          grid: { display: false },
                          title: {
                            display: true,
                            text: 'الموظف',
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          }
                        },
                      },
                    }} 
                  />
                ) : (
                  <div className="text-center text-gray-500 py-16">لا توجد بيانات طلبات متاحة</div>
                )}
              </div>
            </div>

            {/* النصف الثاني: إحصائيات الطلبات */}
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <h3 className="text-base font-semibold text-gray-800">إحصائيات الطلبات لكل موظف</h3>

                <div className="flex items-center gap-4">
                  <select
                    value={employeeOrdersPeriod}
                    onChange={(e) => setEmployeeOrdersPeriod(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="week">أسبوعي</option>
                    <option value="month">شهري</option>
                    <option value="year">سنوي</option>
                    <option value="custom">مخصص</option>
                  </select>
                  {employeeOrdersPeriod === 'month' && (
                    <select
                      value={employeeOrdersMonthSelection}
                      onChange={(e) => setEmployeeOrdersMonthSelection(e.target.value)}
                      className="bg-white text-black py-1 rounded text-sm border"
                    >
                      <option value="current">الشهر الحالي</option>
                      <option value="previous">الشهر السابق</option>
                    </select>
                  )}
                  {employeeOrdersPeriod === 'custom' && (
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={employeeOrdersStartDate}
                        onChange={(e) => setEmployeeOrdersStartDate(e.target.value)}
                        className="border rounded px-2 py-1 text-sm"
                      />
                      <input
                        type="date"
                        value={employeeOrdersEndDate}
                        onChange={(e) => setEmployeeOrdersEndDate(e.target.value)}
                        className="border rounded px-2 py-1 text-sm"
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  {employeeOrdersData?.employees && employeeOrdersData.employees.length > 0 && (
                    <button
                      onClick={() => {
                        const tableData = employeeOrdersData.employees.map((emp: any) => ({
                          الموظف: emp.employeeName,
                          'جديد': emp.orders.byStatus.new,
                          'قيد التنفيذ': emp.orders.byStatus.inProgress,
                          'مكتمل': emp.orders.byStatus.delivered,
                          'ملغي': emp.orders.byStatus.cancelled,
                          'إجمالي': emp.orders.total,
                        }));
                        openModal('إحصائيات الطلبات لكل موظف', ['الموظف', 'جديد', 'قيد التنفيذ', 'مكتمل', 'ملغي', 'إجمالي'], tableData);
                      }}
                      className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                    >
                      عرض الجدول
                    </button>
                  )}
                </div>
              </div>
              <div className="relative h-64">
                {employeeOrdersData?.employees && employeeOrdersData.employees.length > 0 ? (
                  <Bar 
                    data={{
                      labels: employeeOrdersData.employees.map((emp: any) => emp.employeeName),
                      datasets: [
                        {
                          label: 'جديد',
                          data: employeeOrdersData.employees.map((emp: any) => emp.orders.byStatus.new),
                          backgroundColor: '#600000',
                          borderColor: '#600000',
                          borderWidth: 1,
                        },
                        {
                          label: 'قيد التنفيذ',
                          data: employeeOrdersData.employees.map((emp: any) => emp.orders.byStatus.inProgress),
                          backgroundColor: '#F8DADA',
                          borderColor: '#F8DADA',
                          borderWidth: 1,
                        },
                        {
                          label: 'مكتمل',
                          data: employeeOrdersData.employees.map((emp: any) => emp.orders.byStatus.delivered),
                          backgroundColor: primaryColor,
                          borderColor: primaryColor,
                          borderWidth: 1,
                        },
                        {
                          label: 'ملغي',
                          data: employeeOrdersData.employees.map((emp: any) => emp.orders.byStatus.cancelled),
                          backgroundColor: tertiaryColor,
                          borderColor: tertiaryColor,
                          borderWidth: 1,
                        },
                      ],
                    }} 
                    options={{
                      ...commonOptions,
                      plugins: {
                        ...commonOptions.plugins,
                        legend: {
                          display: true,
                          position: 'top' as const,
                          labels: {
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          }
                        },
                        tooltip: {
                          enabled: true,
                          backgroundColor: 'rgba(0, 0, 0, 0.8)',
                          titleFont: { family: '"Tajawal", sans-serif' },
                          bodyFont: { family: '"Tajawal", sans-serif' },
                        },
                      },
                      scales: {
                        y: { 
                          beginAtZero: true,
                          title: {
                            display: true,
                            text: 'عدد الطلبات',
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          }
                        },
                        x: {
                          grid: { display: false },
                          title: {
                            display: true,
                            text: 'الموظف',
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          }
                        },
                      },
                    }} 
                  />
                ) : (
                  <div className="text-center text-gray-500 py-16">لا توجد بيانات طلبات متاحة</div>
                )}
              </div>
            </div>
          </div>

          {/* Row 8.5: إحصائية المكاتب */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
            <h3 className="text-base font-semibold text-gray-800">إحصائية المكاتب - الدائن والمدين والرصيد</h3>

                <div className="flex items-center gap-4">
                <select
                  value={officesFinancialPeriod}
                  onChange={(e) => setOfficesFinancialPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {officesFinancialPeriod === 'month' && (
                  <select
                    value={officesFinancialMonthSelection}
                    onChange={(e) => setOfficesFinancialMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {officesFinancialPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={officesFinancialStartDate}
                      onChange={(e) => setOfficesFinancialStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={officesFinancialEndDate}
                      onChange={(e) => setOfficesFinancialEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4">
                {officesFinancialData?.aggregatedByMonth && officesFinancialData.aggregatedByMonth.length > 0 && (
                  <button
                    onClick={() => {
                      const tableData = officesFinancialData.aggregatedByMonth.map((month: any) => ({
                        الشهر: month.month,
                        'الدائن': month.credit.toFixed(2),
                        'المدين': month.debit.toFixed(2),
                        'الرصيد': month.balance.toFixed(2),
                      }));
                      openModal('إحصائية المكاتب', ['الشهر', 'الدائن', 'المدين', 'الرصيد'], tableData);
                    }}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                )}
              </div>
            </div>
            <div className="relative h-80">
              {officesFinancialData?.aggregatedByMonth && officesFinancialData.aggregatedByMonth.length > 0 ? (
                <Bar 
                  data={{
                    labels: officesFinancialData.aggregatedByMonth.map((month: any) => month.month),
                    datasets: [
                      {
                        label: 'الدائن',
                        data: officesFinancialData.aggregatedByMonth.map((month: any) => month.credit),
                        backgroundColor: primaryColor,
                        borderColor: primaryColor,
                        borderWidth: 1,
                      },
                      {
                        label: 'المدين',
                        data: officesFinancialData.aggregatedByMonth.map((month: any) => month.debit),
                        backgroundColor: secondaryColor,
                        borderColor: secondaryColor,
                        borderWidth: 1,
                      },
                      {
                        label: 'الرصيد',
                        data: officesFinancialData.aggregatedByMonth.map((month: any) => month.balance),
                        backgroundColor: tertiaryColor,
                        borderColor: tertiaryColor,
                        borderWidth: 1,
                      },
                    ],
                  }} 
                  options={{
                    ...commonOptions,
                    plugins: {
                      ...commonOptions.plugins,
                      legend: {
                        display: true,
                        position: 'top' as const,
                        labels: {
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                      tooltip: {
                        enabled: true,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleFont: { family: '"Tajawal", sans-serif' },
                        bodyFont: { family: '"Tajawal", sans-serif' },
                        callbacks: {
                          label: (context: any) => {
                            const label = context.dataset.label || '';
                            const value = context.parsed.y;
                            return `${label}: ${value.toLocaleString()}`;
                          },
                        },
                      },
                    },
                    scales: {
                      y: { 
                        beginAtZero: true,
                        title: {
                          display: true,
                          text: 'المبلغ',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        },
                        ticks: {
                          callback: function(value: any) {
                            return value.toLocaleString();
                          }
                        }
                      },
                      x: {
                        grid: { display: false },
                        title: {
                          display: true,
                          text: 'الشهر',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                    },
                  }} 
                />
              ) : (
                <div className="text-center text-gray-500 py-32">لا توجد بيانات مكاتب متاحة</div>
              )}
            </div>
          </div>

          {/* Row 8.6: إحصائية العهد */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
            <h3 className="text-base font-semibold text-gray-800">إحصائية العهد - المدين والدائن والرصيد</h3>

              <div className="flex items-center gap-4">
                <select
                  value={employeeCashStatsPeriod}
                  onChange={(e) => setEmployeeCashStatsPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {employeeCashStatsPeriod === 'month' && (
                  <select
                    value={employeeCashStatsMonthSelection}
                    onChange={(e) => setEmployeeCashStatsMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {employeeCashStatsPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={employeeCashStatsStartDate}
                      onChange={(e) => setEmployeeCashStatsStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={employeeCashStatsEndDate}
                      onChange={(e) => setEmployeeCashStatsEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4">
                {employeeCashStatsData?.monthlyData && employeeCashStatsData.monthlyData.length > 0 && (
                  <button
                    onClick={() => {
                      const tableData = employeeCashStatsData.monthlyData.map((month: any) => ({
                        الشهر: month.month,
                        'المدين': month.debit.toFixed(2),
                        'الدائن': month.credit.toFixed(2),
                        'الرصيد': month.balance.toFixed(2),
                      }));
                      openModal('إحصائية العهد', ['الشهر', 'المدين', 'الدائن', 'الرصيد'], tableData);
                    }}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                )}
              </div>
            </div>
            <div className="relative h-80">
              {employeeCashStatsData?.monthlyData && employeeCashStatsData.monthlyData.length > 0 ? (
                <Bar 
                  data={{
                    labels: employeeCashStatsData.monthlyData.map((month: any) => month.month),
                    datasets: [
                      {
                        label: 'المدين',
                        data: employeeCashStatsData.monthlyData.map((month: any) => month.debit),
                        backgroundColor: primaryColor,
                        borderColor: primaryColor,
                        borderWidth: 1,
                      },
                      {
                        label: 'الدائن',
                        data: employeeCashStatsData.monthlyData.map((month: any) => month.credit),
                        backgroundColor: secondaryColor,
                        borderColor: secondaryColor,
                        borderWidth: 1,
                      },
                      {
                        label: 'الرصيد',
                        data: employeeCashStatsData.monthlyData.map((month: any) => month.balance),
                        backgroundColor: tertiaryColor,
                        borderColor: tertiaryColor,
                        borderWidth: 1,
                      },
                    ],
                  }} 
                  options={{
                    ...commonOptions,
                    plugins: {
                      ...commonOptions.plugins,
                      legend: {
                        display: true,
                        position: 'top' as const,
                        labels: {
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                      tooltip: {
                        enabled: true,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleFont: { family: '"Tajawal", sans-serif' },
                        bodyFont: { family: '"Tajawal", sans-serif' },
                        callbacks: {
                          label: (context: any) => {
                            const label = context.dataset.label || '';
                            const value = context.parsed.y;
                            return `${label}: ${value.toLocaleString()}`;
                          },
                        },
                      },
                    },
                    scales: {
                      y: { 
                        beginAtZero: true,
                        title: {
                          display: true,
                          text: 'المبلغ',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        },
                        ticks: {
                          callback: function(value: any) {
                            return value.toLocaleString();
                          }
                        }
                      },
                      x: {
                        grid: { display: false },
                        title: {
                          display: true,
                          text: 'الشهر',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                    },
                  }} 
                />
              ) : (
                <div className="text-center text-gray-500 py-32">لا توجد بيانات عهد متاحة</div>
              )}
            </div>
          </div>

          {/* Row 8.7: إحصائية كشف حساب العملاء */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
            <h3 className="text-base font-semibold text-gray-800">إحصائية كشف حساب العملاء</h3>

              <div className="flex items-center gap-4">
                <select
                  value={clientAccountsStatsPeriod}
                  onChange={(e) => setClientAccountsStatsPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {clientAccountsStatsPeriod === 'month' && (
                  <select
                    value={clientAccountsStatsMonthSelection}
                    onChange={(e) => setClientAccountsStatsMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {clientAccountsStatsPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={clientAccountsStatsStartDate}
                      onChange={(e) => setClientAccountsStatsStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={clientAccountsStatsEndDate}
                      onChange={(e) => setClientAccountsStatsEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4">
                {clientAccountsStatsData?.monthlyData && clientAccountsStatsData.monthlyData.length > 0 && (
                  <button
                    onClick={() => {
                      const tableData = clientAccountsStatsData.monthlyData.map((month: any) => ({
                        الشهر: month.month,
                        'عدد العملاء': month.clientsCount,
                        'إجمالي الإيرادات': month.totalRevenue.toFixed(2),
                        'إجمالي المصروفات': month.totalExpenses.toFixed(2),
                        'إجمالي الصافي': month.netAmount.toFixed(2),
                      }));
                      openModal('إحصائية كشف حساب العملاء', ['الشهر', 'عدد العملاء', 'إجمالي الإيرادات', 'إجمالي المصروفات', 'إجمالي الصافي'], tableData);
                    }}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                )}
              </div>
            </div>
            <div className="relative h-80">
              {clientAccountsStatsData?.monthlyData && clientAccountsStatsData.monthlyData.length > 0 ? (
                <Bar 
                  data={{
                    labels: clientAccountsStatsData.monthlyData.map((month: any) => month.month),
                    datasets: [
                      {
                        label: 'عدد العملاء',
                        data: clientAccountsStatsData.monthlyData.map((month: any) => month.clientsCount),
                        backgroundColor: primaryColor,
                        borderColor: primaryColor,
                        borderWidth: 1,
                        yAxisID: 'y',
                      },
                      {
                        label: 'إجمالي الإيرادات',
                        data: clientAccountsStatsData.monthlyData.map((month: any) => month.totalRevenue),
                        backgroundColor: secondaryColor,
                        borderColor: secondaryColor,
                        borderWidth: 1,
                        yAxisID: 'y1',
                      },
                      {
                        label: 'إجمالي المصروفات',
                        data: clientAccountsStatsData.monthlyData.map((month: any) => month.totalExpenses),
                        backgroundColor: tertiaryColor,
                        borderColor: tertiaryColor,
                        borderWidth: 1,
                        yAxisID: 'y1',
                      },
                      {
                        label: 'إجمالي الصافي',
                        data: clientAccountsStatsData.monthlyData.map((month: any) => month.netAmount),
                        backgroundColor: lightColor,
                        borderColor: lightColor,
                        borderWidth: 1,
                        yAxisID: 'y1',
                      },
                    ],
                  }} 
                  options={{
                    ...commonOptions,
                    plugins: {
                      ...commonOptions.plugins,
                      legend: {
                        display: true,
                        position: 'top' as const,
                        labels: {
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                      tooltip: {
                        enabled: true,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleFont: { family: '"Tajawal", sans-serif' },
                        bodyFont: { family: '"Tajawal", sans-serif' },
                        callbacks: {
                          label: (context: any) => {
                            const label = context.dataset.label || '';
                            const value = context.parsed.y;
                            if (label === 'عدد العملاء') {
                              return `${label}: ${value}`;
                            }
                            return `${label}: ${value.toLocaleString()}`;
                          },
                        },
                      },
                    },
                    scales: {
                      y: { 
                        type: 'linear' as const,
                        position: 'left' as const,
                        beginAtZero: true,
                        title: {
                          display: true,
                          text: 'عدد العملاء',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        },
                        ticks: {
                          stepSize: 1,
                          precision: 0,
                        }
                      },
                      y1: {
                        type: 'linear' as const,
                        position: 'right' as const,
                        beginAtZero: true,
                        title: {
                          display: true,
                          text: 'المبلغ',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        },
                        ticks: {
                          callback: function(value: any) {
                            return value.toLocaleString();
                          }
                        },
                        grid: {
                          drawOnChartArea: false,
                        },
                      },
                      x: {
                        grid: { display: false },
                        title: {
                          display: true,
                          text: 'الشهر',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                    },
                  }} 
                />
              ) : (
                <div className="text-center text-gray-500 py-32">لا توجد بيانات كشف حساب عملاء متاحة</div>
              )}
            </div>
          </div>

          {/* Row 8.8: إحصائية قائمة الدخل */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <div className="flex items-center gap-4">
                <select
                  value={incomeStatementStatsPeriod}
                  onChange={(e) => setIncomeStatementStatsPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {incomeStatementStatsPeriod === 'month' && (
                  <select
                    value={incomeStatementStatsMonthSelection}
                    onChange={(e) => setIncomeStatementStatsMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {incomeStatementStatsPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={incomeStatementStatsStartDate}
                      onChange={(e) => setIncomeStatementStatsStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={incomeStatementStatsEndDate}
                      onChange={(e) => setIncomeStatementStatsEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex gap-3">
                {incomeStatementStatsData?.totals && (
                  <>
                    <div className="bg-teal-800 text-white px-4 py-3 rounded text-center min-w-[150px]">
                      <div className="text-xs mb-1">إجمالي العقود</div>
                      <div className="text-lg font-bold">{incomeStatementStatsData.totals.contractsCount}</div>
                    </div>
                    <div className="bg-gray-100 text-gray-700 px-4 py-3 rounded text-center min-w-[150px]">
                      <div className="text-xs mb-1">إجمالي الإيرادات</div>
                      <div className="text-lg font-bold">{incomeStatementStatsData.totals.totalRevenues.toLocaleString()}</div>
                    </div>
                    <div className="bg-blue-100 text-blue-700 px-4 py-3 rounded text-center min-w-[150px]">
                      <div className="text-xs mb-1">صافي الربح</div>
                      <div className="text-lg font-bold">{incomeStatementStatsData.totals.netProfitAfterZakat.toLocaleString()}</div>
                    </div>
                    <div className="bg-blue-50 text-blue-600 px-4 py-3 rounded text-center min-w-[150px]">
                      <div className="text-xs mb-1">إجمالي المصروفات</div>
                      <div className="text-lg font-bold">{incomeStatementStatsData.totals.totalExpenses.toLocaleString()}</div>
                    </div>
                  </>
                )}
              </div>
              <div className="flex items-center gap-4">
                <h3 className="text-base font-semibold text-gray-800">إحصائية قائمة الدخل</h3>
                {incomeStatementStatsData?.monthlyData && incomeStatementStatsData.monthlyData.length > 0 && (
                  <button
                    onClick={() => {
                      const tableData = incomeStatementStatsData.monthlyData.map((month: any) => ({
                        الشهر: month.month,
                        'عدد العقود': month.contractsCount,
                        'الإيرادات': month.totalRevenues.toFixed(2),
                        'المصروفات': month.totalExpenses.toFixed(2),
                        'صافي الربح': month.netProfitAfterZakat.toFixed(2),
                      }));
                      openModal('إحصائية قائمة الدخل', ['الشهر', 'عدد العقود', 'الإيرادات', 'المصروفات', 'صافي الربح'], tableData);
                    }}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                )}
              </div>
            </div>
            <div className="mb-4 text-sm text-gray-600 text-right">
              يوضح هذا الرسم البياني المؤشرات المالية الرئيسية، بما في ذلك عدد العملاء، إجمالي الايرادات، المصروفات، وصافي الإيرادات خلال الفترة الزمنية المحددة
            </div>
            <div className="relative h-80">
              {incomeStatementStatsData?.monthlyData && incomeStatementStatsData.monthlyData.length > 0 ? (
                <Bar 
                  data={{
                    labels: incomeStatementStatsData.monthlyData.map((month: any) => month.month),
                    datasets: [
                      {
                        label: 'إجمالي الإيرادات',
                        data: incomeStatementStatsData.monthlyData.map((month: any) => month.totalRevenues),
                        backgroundColor: 'rgba(255, 179, 186, 0.6)',
                        borderColor: 'rgba(255, 179, 186, 1)',
                        borderWidth: 1,
                        yAxisID: 'y',
                      },
                      {
                        label: 'إجمالي المصروفات',
                        data: incomeStatementStatsData.monthlyData.map((month: any) => month.totalExpenses),
                        backgroundColor: 'rgba(173, 216, 230, 0.6)',
                        borderColor: 'rgba(173, 216, 230, 1)',
                        borderWidth: 1,
                        yAxisID: 'y',
                      },
                      {
                        label: 'صافي الربح',
                        data: incomeStatementStatsData.monthlyData.map((month: any) => month.netProfitAfterZakat),
                        type: 'line' as const,
                        borderColor: '#2d7a7a',
                        backgroundColor: 'rgba(45, 122, 122, 0.1)',
                        borderWidth: 2,
                        pointRadius: 4,
                        pointBackgroundColor: '#2d7a7a',
                        tension: 0.3,
                        fill: false,
                        yAxisID: 'y',
                      },
                    ],
                  } as any} 
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                      mode: 'index' as const,
                      intersect: false,
                    },
                    plugins: {
                      legend: {
                        display: true,
                        position: 'top' as const,
                        labels: {
                          font: { family: '"Tajawal", sans-serif', size: 14 },
                          usePointStyle: true,
                        }
                      },
                      tooltip: {
                        enabled: true,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleFont: { family: '"Tajawal", sans-serif' },
                        bodyFont: { family: '"Tajawal", sans-serif' },
                        callbacks: {
                          label: (context: any) => {
                            const label = context.dataset.label || '';
                            const value = context.parsed.y;
                            return `${label}: ${value.toLocaleString()}`;
                          },
                        },
                      },
                    },
                    scales: {
                      y: { 
                        type: 'linear' as const,
                        position: 'right' as const,
                        beginAtZero: true,
                        title: {
                          display: true,
                          text: 'المبلغ',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        },
                        ticks: {
                          callback: function(value: any) {
                            return value.toLocaleString();
                          }
                        }
                      },
                      x: {
                        grid: { display: false },
                        title: {
                          display: true,
                          text: 'الشهر',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                    },
                  }} 
                />
              ) : (
                <div className="text-center text-gray-500 py-32">لا توجد بيانات قائمة الدخل متاحة</div>
              )}
            </div>
          </div>

          {/* Row 8.9: إحصائية تقرير المالي المساند */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <div className="flex items-center gap-4">
                <select
                  value={musanadFinancialStatsPeriod}
                  onChange={(e) => setMusanadFinancialStatsPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {musanadFinancialStatsPeriod === 'month' && (
                  <select
                    value={musanadFinancialStatsMonthSelection}
                    onChange={(e) => setMusanadFinancialStatsMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {musanadFinancialStatsPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={musanadFinancialStatsStartDate}
                      onChange={(e) => setMusanadFinancialStatsStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={musanadFinancialStatsEndDate}
                      onChange={(e) => setMusanadFinancialStatsEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex gap-3">
                {musanadFinancialStatsData?.totals && (
                  <>
                    <div className="bg-gray-100 text-gray-700 px-4 py-3 rounded text-center min-w-[150px]">
                      <div className="text-xs mb-1">إجمالي الإيرادات</div>
                      <div className="text-lg font-bold">{musanadFinancialStatsData.totals.totalRevenues.toLocaleString()}</div>
                    </div>
                    <div className="bg-blue-50 text-blue-600 px-4 py-3 rounded text-center min-w-[150px]">
                      <div className="text-xs mb-1">إجمالي المصروفات</div>
                      <div className="text-lg font-bold">{musanadFinancialStatsData.totals.totalExpenses.toLocaleString()}</div>
                    </div>
                    <div className="bg-teal-800 text-white px-4 py-3 rounded text-center min-w-[150px]">
                      <div className="text-xs mb-1">صافي الربح</div>
                      <div className="text-lg font-bold">{musanadFinancialStatsData.totals.totalNet.toLocaleString()}</div>
                    </div>
                  </>
                )}
              </div>
              <div className="flex items-center gap-4">
                <h3 className="text-base font-semibold text-gray-800">إحصائية تقرير المالي المساند</h3>
                {musanadFinancialStatsData?.monthlyData && musanadFinancialStatsData.monthlyData.length > 0 && (
                  <button
                    onClick={() => {
                      const tableData = musanadFinancialStatsData.monthlyData.map((month: any) => ({
                        الشهر: month.month,
                        'الإيرادات': month.totalRevenues.toFixed(2),
                        'المصروفات': month.totalExpenses.toFixed(2),
                        'الصافي': month.totalNet.toFixed(2),
                      }));
                      openModal('إحصائية تقرير المالي المساند', ['الشهر', 'الإيرادات', 'المصروفات', 'الصافي'], tableData);
                    }}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                )}
              </div>
            </div>
            <div className="mb-4 text-sm text-gray-600 text-right">
              يوضح الرسم البياني أهم المؤشرات المالية والإدارية بما في ذلك الإيرادات المصروفات واجمالي الصافي خلال الفترة الزمنية المحددة
            </div>
            <div className="relative h-80">
              {musanadFinancialStatsData?.monthlyData && musanadFinancialStatsData.monthlyData.length > 0 ? (
                <Bar 
                  data={{
                    labels: musanadFinancialStatsData.monthlyData.map((month: any) => month.month),
                    datasets: [
                      {
                        label: 'إجمالي الإيرادات',
                        data: musanadFinancialStatsData.monthlyData.map((month: any) => month.totalRevenues),
                        backgroundColor: 'rgba(255, 179, 186, 0.6)',
                        borderColor: 'rgba(255, 179, 186, 1)',
                        borderWidth: 1,
                        yAxisID: 'y',
                      },
                      {
                        label: 'إجمالي المصروفات',
                        data: musanadFinancialStatsData.monthlyData.map((month: any) => month.totalExpenses),
                        backgroundColor: 'rgba(144, 238, 144, 0.6)',
                        borderColor: 'rgba(144, 238, 144, 1)',
                        borderWidth: 1,
                        yAxisID: 'y',
                      },
                      {
                        label: 'إجمالي الصافي',
                        data: musanadFinancialStatsData.monthlyData.map((month: any) => month.totalNet),
                        type: 'line' as const,
                        borderColor: '#2d7a7a',
                        backgroundColor: 'rgba(45, 122, 122, 0.1)',
                        borderWidth: 2,
                        pointRadius: 4,
                        pointBackgroundColor: '#2d7a7a',
                        tension: 0.3,
                        fill: false,
                        yAxisID: 'y',
                      },
                    ],
                  } as any} 
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                      mode: 'index' as const,
                      intersect: false,
                    },
                    plugins: {
                      legend: {
                        display: true,
                        position: 'top' as const,
                        labels: {
                          font: { family: '"Tajawal", sans-serif', size: 14 },
                          usePointStyle: true,
                        }
                      },
                      tooltip: {
                        enabled: true,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleFont: { family: '"Tajawal", sans-serif' },
                        bodyFont: { family: '"Tajawal", sans-serif' },
                        callbacks: {
                          label: (context: any) => {
                            const label = context.dataset.label || '';
                            const value = context.parsed.y;
                            return `${label}: ${value.toLocaleString()}`;
                          },
                        },
                      },
                    },
                    scales: {
                      y: { 
                        type: 'linear' as const,
                        position: 'right' as const,
                        beginAtZero: true,
                        title: {
                          display: true,
                          text: 'المبلغ',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        },
                        ticks: {
                          callback: function(value: any) {
                            return value.toLocaleString();
                          }
                        }
                      },
                      x: {
                        grid: { display: false },
                        title: {
                          display: true,
                          text: 'الشهر',
                          font: { family: '"Tajawal", sans-serif', size: 14 }
                        }
                      },
                    },
                  }} 
                />
              ) : (
                <div className="text-center text-gray-500 py-32">لا توجد بيانات تقرير مالي مساند متاحة</div>
              )}
            </div>
          </div>

          {/* Row 8.10: إحصائية التسوية المالية */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <div className="flex items-center gap-4">
                <select
                  value={settlementStatsPeriod}
                  onChange={(e) => setSettlementStatsPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {settlementStatsPeriod === 'month' && (
                  <select
                    value={settlementStatsMonthSelection}
                    onChange={(e) => setSettlementStatsMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {settlementStatsPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={settlementStatsStartDate}
                      onChange={(e) => setSettlementStatsStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={settlementStatsEndDate}
                      onChange={(e) => setSettlementStatsEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
                <h3 className="text-base font-semibold text-gray-800">إحصائية التسوية المالية</h3>
                {settlementStatsData?.monthlyData && settlementStatsData.monthlyData.length > 0 && (
                  <button
                    onClick={() => {
                      const tableData = settlementStatsData.monthlyData.map((month: any) => ({
                        الشهر: month.month,
                        'قيمة العقود': month.contractValue.toFixed(2),
                        'اجمالي المدفوعات': month.totalPaid.toFixed(2),
                        'اجمالي المصروفات': month.totalExpenses.toFixed(2),
                        'الصافي': month.netAmount.toFixed(2),
                      }));
                      openModal('إحصائية التسوية المالية', ['الشهر', 'قيمة العقود', 'اجمالي المدفوعات', 'اجمالي المصروفات', 'الصافي'], tableData);
                    }}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                )}
              </div>
            </div>
            <div className="mb-4 text-sm text-gray-600 text-right">
              يوضح الرسم البياني المؤشرات الرئيسية للتسوية المالية، بما في ذلك قيمة العقود، اجمالي المدفوعات، اجمالي المصروفات والصافي خلال الفترة المحددة.
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left Section: Combination Chart */}
              <div className="lg:col-span-2 relative h-80">
                {settlementStatsData?.monthlyData && settlementStatsData.monthlyData.length > 0 ? (
                  <Bar 
                    data={{
                      labels: settlementStatsData.monthlyData.map((month: any) => month.month),
                      datasets: [
                        {
                          label: 'قيمة العقود',
                          data: settlementStatsData.monthlyData.map((month: any) => month.contractValue),
                          backgroundColor: 'rgba(255, 179, 186, 0.6)',
                          borderColor: 'rgba(255, 179, 186, 1)',
                          borderWidth: 1,
                          yAxisID: 'y',
                        },
                        {
                          label: 'اجمالي المدفوعات',
                          data: settlementStatsData.monthlyData.map((month: any) => month.totalPaid),
                          backgroundColor: 'rgba(173, 216, 230, 0.6)',
                          borderColor: 'rgba(173, 216, 230, 1)',
                          borderWidth: 1,
                          yAxisID: 'y',
                        },
                        {
                          label: 'اجمالي المصروفات',
                          data: settlementStatsData.monthlyData.map((month: any) => month.totalExpenses),
                          backgroundColor: 'rgba(144, 238, 144, 0.6)',
                          borderColor: 'rgba(144, 238, 144, 1)',
                          borderWidth: 1,
                          yAxisID: 'y',
                        },
                        {
                          label: 'الصافي',
                          data: settlementStatsData.monthlyData.map((month: any) => month.netAmount),
                          type: 'line' as const,
                          borderColor: '#2d7a7a',
                          backgroundColor: 'rgba(45, 122, 122, 0.1)',
                          borderWidth: 2,
                          pointRadius: 4,
                          pointBackgroundColor: '#2d7a7a',
                          tension: 0.3,
                          fill: false,
                          yAxisID: 'y',
                        },
                      ],
                    } as any} 
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      interaction: {
                        mode: 'index' as const,
                        intersect: false,
                      },
                      plugins: {
                        legend: {
                          display: true,
                          position: 'top' as const,
                          labels: {
                            font: { family: '"Tajawal", sans-serif', size: 14 },
                            usePointStyle: true,
                          }
                        },
                        tooltip: {
                          enabled: true,
                          backgroundColor: 'rgba(0, 0, 0, 0.8)',
                          titleFont: { family: '"Tajawal", sans-serif' },
                          bodyFont: { family: '"Tajawal", sans-serif' },
                          callbacks: {
                            label: (context: any) => {
                              const label = context.dataset.label || '';
                              const value = context.parsed.y;
                              return `${label}: ${value.toLocaleString()}`;
                            },
                          },
                        },
                      },
                      scales: {
                        y: { 
                          type: 'linear' as const,
                          position: 'right' as const,
                          beginAtZero: true,
                          title: {
                            display: true,
                            text: 'المبلغ',
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          },
                          ticks: {
                            callback: function(value: any) {
                              return value.toLocaleString();
                            }
                          }
                        },
                        x: {
                          grid: { display: false },
                          title: {
                            display: true,
                            text: 'الشهر',
                            font: { family: '"Tajawal", sans-serif', size: 14 }
                          }
                        },
                      },
                    }} 
                  />
                ) : (
                  <div className="text-center text-gray-500 py-32">لا توجد بيانات تسوية مالية متاحة</div>
                )}
              </div>

              {/* Right Section: Donut Chart and Summary */}
              <div className="lg:col-span-1 flex flex-col items-center justify-center">
                {settlementStatsData?.totals ? (
                  <>
                    <div className="relative w-64 h-64 mb-6">
                      <Doughnut
                        data={{
                          labels: ['الصافي', 'اجمالي المصروفات', 'اجمالي المدفوعات'],
                          datasets: [
                            {
                              data: [
                                settlementStatsData.totals.totalNet,
                                settlementStatsData.totals.totalExpenses,
                                settlementStatsData.totals.totalPaid,
                              ],
                              backgroundColor: [
                                'rgba(255, 179, 186, 0.8)',
                                'rgba(173, 216, 230, 0.8)',
                                '#2d7a7a',
                              ],
                              borderColor: [
                                'rgba(255, 179, 186, 1)',
                                'rgba(173, 216, 230, 1)',
                                '#2d7a7a',
                              ],
                              borderWidth: 2,
                            },
                          ],
                        }}
                        options={{
                          responsive: true,
                          maintainAspectRatio: true,
                          plugins: {
                            legend: {
                              display: false,
                            },
                            tooltip: {
                              enabled: true,
                              backgroundColor: 'rgba(0, 0, 0, 0.8)',
                              titleFont: { family: '"Tajawal", sans-serif' },
                              bodyFont: { family: '"Tajawal", sans-serif' },
                              callbacks: {
                                label: (context: any) => {
                                  const label = context.label || '';
                                  const value = context.parsed;
                                  const total = context.dataset.data.reduce((a: number, b: number) => a + b, 0);
                                  const percentage = ((value / total) * 100).toFixed(1);
                                  return `${label}: ${value.toLocaleString()} (${percentage}%)`;
                                },
                              },
                            },
                          },
                          cutout: '60%',
                        }}
                      />
                      {/* Center Text */}
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="text-center">
                          <div className="text-3xl font-bold text-gray-800">
                            {(settlementStatsData.totals.totalPaid + settlementStatsData.totals.totalExpenses + settlementStatsData.totals.totalNet).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </div>
                    {/* Summary Labels */}
                    <div className="space-y-3 w-full">
                      <div className="flex items-center gap-3">
                        <div className="w-4 h-4 rounded" style={{ backgroundColor: 'rgba(255, 179, 186, 0.8)' }}></div>
                        <div className="flex-1 text-right">
                          <div className="text-sm text-gray-600">الصافي</div>
                          <div className="text-lg font-bold text-gray-800">{settlementStatsData.totals.totalNet.toLocaleString()}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="w-4 h-4 rounded" style={{ backgroundColor: 'rgba(173, 216, 230, 0.8)' }}></div>
                        <div className="flex-1 text-right">
                          <div className="text-sm text-gray-600">اجمالي المصروفات</div>
                          <div className="text-lg font-bold text-gray-800">{settlementStatsData.totals.totalExpenses.toLocaleString()}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="w-4 h-4 rounded" style={{ backgroundColor: '#2d7a7a' }}></div>
                        <div className="flex-1 text-right">
                          <div className="text-sm text-gray-600">اجمالي المدفوعات</div>
                          <div className="text-lg font-bold text-gray-800">{settlementStatsData.totals.totalPaid.toLocaleString()}</div>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-center text-gray-500 py-16">لا توجد بيانات</div>
                )}
              </div>
            </div>
          </div>

          {/* Row 8.11: إحصائية الاقرار الضريبي */}
          <div className="bg-white rounded-xl p-6 shadow-sm mb-5">
            <div className="flex justify-between items-center mb-5 pb-4 border-b-2 border-gray-200">
              <div className="flex items-center gap-4">
                <select
                  value={taxMonthlyStatsPeriod}
                  onChange={(e) => setTaxMonthlyStatsPeriod(e.target.value)}
                  className="bg-white text-black py-1 rounded text-sm border"
                >
                  <option value="week">أسبوعي</option>
                  <option value="month">شهري</option>
                  <option value="year">سنوي</option>
                  <option value="custom">مخصص</option>
                </select>
                {taxMonthlyStatsPeriod === 'month' && (
                  <select
                    value={taxMonthlyStatsMonthSelection}
                    onChange={(e) => setTaxMonthlyStatsMonthSelection(e.target.value)}
                    className="bg-white text-black py-1 rounded text-sm border"
                  >
                    <option value="current">الشهر الحالي</option>
                    <option value="previous">الشهر السابق</option>
                  </select>
                )}
                {taxMonthlyStatsPeriod === 'custom' && (
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={taxMonthlyStatsStartDate}
                      onChange={(e) => setTaxMonthlyStatsStartDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                    <input
                      type="date"
                      value={taxMonthlyStatsEndDate}
                      onChange={(e) => setTaxMonthlyStatsEndDate(e.target.value)}
                      className="border rounded px-2 py-1 text-sm"
                    />
                  </div>
                )}
                <h3 className="text-base font-semibold text-gray-800">إحصائية الاقرار الضريبي</h3>
                {taxMonthlyStatsData?.monthlyData && taxMonthlyStatsData.monthlyData.length > 0 && (
                  <button
                    onClick={() => {
                      const tableData = taxMonthlyStatsData.monthlyData.map((month: any) => ({
                        الشهر: month.month,
                        'اجمالي ضريبة المبيعات': month.totalSalesTax.toFixed(2),
                        'اجمالي ضريبة المشتريات': month.totalPurchaseTax.toFixed(2),
                        'اجمالي الضريبة المستحقة': month.netDueTax.toFixed(2),
                      }));
                      openModal('إحصائية الاقرار الضريبي', ['الشهر', 'اجمالي ضريبة المبيعات', 'اجمالي ضريبة المشتريات', 'اجمالي الضريبة المستحقة'], tableData);
                    }}
                    className="bg-teal-700 text-white px-4 py-2 rounded text-sm hover:bg-teal-800"
                  >
                    عرض الجدول
                  </button>
                )}
              </div>
            </div>
            <div className="mb-4 text-sm text-gray-600 text-right">
              يوضح الرسم البياني المؤشرات الرئيسية للإقرار الضريبي، بما في ذلك ضريبة المبيعات، ضريبة المشتريات وصافي الضريبة المستحقة خلال الفترة المحددة.
            </div>
            <div className="relative h-96">
              {taxMonthlyStatsData?.monthlyData && taxMonthlyStatsData.monthlyData.length > 0 ? (
                <Bar 
                  data={{
                    labels: taxMonthlyStatsData.monthlyData.map((month: any) => month.month),
                    datasets: [
                      {
                        label: 'اجمالي ضريبة المبيعات',
                        data: taxMonthlyStatsData.monthlyData.map((month: any) => month.totalSalesTax),
                        backgroundColor: '#2d7a7a', // Dark teal/green
                        borderColor: '#2d7a7a',
                        borderWidth: 1,
                      },
                      {
                        label: 'اجمالي ضريبة المشتريات',
                        data: taxMonthlyStatsData.monthlyData.map((month: any) => month.totalPurchaseTax),
                        backgroundColor: '#7dd3c0', // Light teal/mint green
                        borderColor: '#7dd3c0',
                        borderWidth: 1,
                      },
                      {
                        label: 'اجمالي الضريبة المستحقة',
                        data: taxMonthlyStatsData.monthlyData.map((month: any) => month.netDueTax),
                        backgroundColor: '#a8c5e0', // Light blue/lavender
                        borderColor: '#a8c5e0',
                        borderWidth: 1,
                      },
                    ],
                  }} 
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: {
                        display: true,
                        position: 'bottom' as const,
                        labels: {
                          font: { family: '"Tajawal", sans-serif', size: 12 },
                          padding: 15,
                        },
                      },
                      tooltip: {
                        enabled: true,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleFont: { family: '"Tajawal", sans-serif' },
                        bodyFont: { family: '"Tajawal", sans-serif' },
                        callbacks: {
                          label: (context: any) => {
                            const value = context.parsed.y;
                            return `${context.dataset.label}: ${value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
                          },
                        },
                      },
                    },
                    scales: {
                      y: {
                        beginAtZero: true,
                        ticks: {
                          stepSize: 4000,
                          font: {
                            family: '"Tajawal", sans-serif',
                            size: 12,
                          },
                          callback: function(value: any) {
                            return value.toLocaleString('ar-SA');
                          },
                        },
                        grid: {
                          color: 'rgba(0, 0, 0, 0.1)',
                        },
                      },
                      x: {
                        ticks: {
                          font: {
                            family: '"Tajawal", sans-serif',
                            size: 11,
                          },
                        },
                        grid: {
                          display: false,
                        },
                      },
                    },
                  }} 
                />
              ) : (
                <div className="text-center text-gray-500 py-32">لا توجد بيانات اقرار ضريبي متاحة</div>
              )}
            </div>
          </div>

 
      
        </div>

        {/* Modal */}
        <DataTableModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={modalTitle}
          columns={modalColumns}
          data={modalData}
          userName={userName}
        />
      </div>
    </Layout>
  );
}