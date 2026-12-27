

import classNames from "classnames";
import Link from "next/link";
import Style from "../../../styles/Home.module.css";
import { useRouter } from "next/router";
import { useEffect, useState, useCallback, useMemo } from "react";
import {
  ArticleIcon,
  CollapsIcon,
  HomeIcon,
  LogoutIcon,
} from "../../../components/icons";
import { FaCog, FaChevronDown, FaHotel, FaFirstOrderAlt, FaPersonBooth, FaEnvelope, FaDailymotion, FaBuilding, FaEnvelopeOpen, FaExclamationTriangle, FaPlane, FaEye, FaGlobe, FaUserTie, FaFemale, FaUsers, FaExchangeAlt } from "react-icons/fa";
import { jwtDecode } from "jwt-decode";
import { useSidebar } from "utils/sidebarcontext";
import { AlertOutlined, BellFilled, BellOutlined, DollarCircleFilled, FileWordOutlined, MessageOutlined, NotificationFilled, NotificationOutlined } from "@ant-design/icons";
import { CurrencyDollarIcon, DocumentAddIcon, DocumentIcon, DocumentTextIcon, TemplateIcon } from "@heroicons/react/outline";
import { PeopleIcon } from "icons";
import ReportsIcon from "components/icons/reports";
interface MenuItem {
  id: number;
  label: string;
  icon: React.ElementType;
  link?: string;
  subItems?: SubMenuItem[];
}

interface SubMenuItem {
  id: number;
  label: string;
  link: string;
}
function Bell() {
  return( 
     <svg xmlns="http://www.w3.org/2000/svg"
     viewBox="0 0 24 24"
     fill="currentColor"
     className="w-6 h-6">
  <path d="M12 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 006 14h12a1 1 0 00.707-1.707L18 11.586V8a6 6 0 00-6-6z" />
  <path d="M10 18a2 2 0 104 0h-4z" />
</svg>

  )
}
function MachineLearningIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      className={props.className || "w-6 h-6"}
      {...props}
    >
      {/* Rounded AI badge outline */}
      <rect
        x="2.25"
        y="4.25"
        width="19.5"
        height="15.5"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      {/* Crisp bold "AI" typography */}
      <text
        x="11.2"
        y="15.1"
        textAnchor="middle"
        fill="currentColor"
        fontSize="9.2"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        letterSpacing="0.3"
      >
        AI
      </text>
      {/* Sparkle accent at top-right */}
      <path
        d="M19.2 1.6L19.85 3.35L21.6 4L19.85 4.65L19.2 6.4L18.55 4.65L16.8 4L18.55 3.35L19.2 1.6Z"
        fill="currentColor"
      />
    </svg>
  );
}
const menuItems: MenuItem[] = [
  { id: 1, label: "الرئيسية", icon: HomeIcon, link: "/admin/home" },
  {
    id: 2,
    label: " الطلبات",
    icon: DocumentTextIcon,
    subItems: [
      { id: 21, label: "طلبات جديدة", link: "/admin/neworders" },
      { id: 22, label: "الطلبات تحت الاجراء", link: "/admin/currentorderstest" },
      { id: 23, label: "الطلبات المكتملة", link: "/admin/endedorders" },
      { id: 24, label: "الطلبات الملغية", link: "/admin/rejectedorders" },
      { id: 25, label: "معاملات نقل الكفالة", link: "/admin/transfersponsorship" },
    ],
  },
  {
    id: 3,
    label: "العملاء",
    icon: FaUserTie,
    subItems: [
      { id: 31, label: "العملاء", link: "/admin/clients" },
      { id: 32, label: "العملاء المحتملون", link: "/admin/quick_clients" },
      { id: 33, label: "عملاء الخصومات", link: "/admin/discount-clients" },
    ],
  },
  {
    id: 4,
    label: "العمالة",
    icon: FaUsers,
    subItems: [
      { id: 41, label: "عمالة نسائية", link: "/admin/fulllist" },
      { id: 42, label: "عمالة رجالية", link: "/admin/male-workers" },
    ],
  },
  {
    id: 5,
    label: "شؤون الاقامة",
    icon: FaBuilding,
    subItems: [
      { id: 51, label: "التسكين (المتواجدات)", link: "/admin/housedarrivals" },
      { id: 511, label: "مغادرات السكن", link: "/admin/housing-departures" },
      { id: 513, label: "بلاغات الهروب", link: "/admin/escapes" },
      { id: 10121, label: "الجلسات", link: "/admin/sessions" },
      
      { id: 52, label: "الاعاشات", link: "/admin/checkedtable" },
    ],
  },
  {
    id: 2002,
        label: "الوصول و المغادرة",
    icon: FaPlane,
    subItems: [
      { id: 512, label: "الوصول", link: "/admin/arrival-list" },
      { id: 522, label: "المغادرة", link: "/admin/deparatures" },
    ],
  },
  {
    id: 9,
    label: " المراسلات",
    icon: FaEnvelope,
    subItems: [
      { id: 91, label: "قائمة المراسلات", link: "/admin/messages" },
      { id: 92, label: "قائمة البريد الالكتروني", link: "/admin/email-list" },
      // { id: 93, label: "ارسال رسالة", link: "/admin/send_message_to_office" },
    ],
  },{
    id: 254,
    label: " المحاسبة",
    icon:CurrencyDollarIcon,
    subItems: [
      { id: 91, label: "كشف حساب المكاتب الخارجية", link: "/admin/foreign_offices_financial" },
      { id: 92, label: "كشف حساب العملاء", link: "/admin/client-accounts" },
      { id: 93, label: "كشف حساب عهدة المصروفات", link: "/admin/employee_cash" },
      { id: 94, label: "التقرير المالي لمساند", link: "/admin/musanad_finacial" },
      { id: 94, label: "التسوية المالية", link: "/admin/settlement" },
      { id: 2145, label: "الاقرارات الضريبية", link: "/admin/taxation" },
      { id: 2145, label: " الموظفين", link: "/admin/employees" },

      { id: 92, label: "قائمة الدخل", link: "/admin/incomestatments-updated" },
      { id: 95, label: "سجل النظام المحاسبي", link: "/admin/account-systemlogs" },
      { id: 96, label: "مراجعة وترحيل القيود", link: "/admin/accounting-review" },

    ],
  },{
    id: 8000,
    label: "قسم الذكاء الاصطناعي",
    icon: MachineLearningIcon,
    subItems: [
      { id: 91, label: "New CV", link: "/admin/pdf-processor" },
      { id: 92, label: "CV Generated BY AI", link: "/admin/automaticpreview" },
      { id: 93, label: "تحسين وتوضيح الصور", link: "/admin/image-upscale-test" },
    ],
  },
  { id: 7, label: "التقارير", icon: ReportsIcon, link: "/admin/reportsconverted" },
  { id: 8, label: "القوالب", icon: TemplateIcon, link: "/admin/templates" },
  {
    id: 12,
    label: "التحكم في الموقع الخارجي",
    icon: FaGlobe,
    link: "/admin/external-website",
  },
 
 {
    id: 11,
    label: "الشكاوى",
    icon: FaExclamationTriangle,
    link: "/admin/complaints",
  },{
    id: 15,
    label: "مركز الرقابة",
    icon: FaEye,
    link: "/admin/control-center",
  },
  {
    id: 16,
    label: "الطلبات الداخلية",
    icon: FaExchangeAlt,
    link: "/admin/internal-requests",
  },
  { id: 6, label: "الاشعارات", icon: Bell, link: "/admin/notifications" },
  {
    id: 10,
    label: "الإعدادات",
    icon: FaCog,
    subItems: [
      // { id: 91, label: "الملف الشخصي", link: "/admin/messages_list" },
      // { id: 92, label: " المحاسبين", link: "/admin/send_message_to_office" },
      { id: 93, label: "سجل العمليات", link: "/admin/systemlogs" },
      { id: 94, label: " المستخدمين", link: "/admin/authorizations" },
      { id: 95, label: "إعدادات النظام", link: "/admin/system_settings" },
      { id: 98, label: "الملف الشخصي", link: "/admin/personal_page" },
      { id: 99, label: "وضع الاختبار", link: "#" },
    ],
  }
];

const Sidebar = (props: any) => {
  const { toggleCollapse, setToggleCollapse } = useSidebar();
  const [openMenu, setOpenMenu] = useState<number | null>(null);
  const router = useRouter();
  const [image, setImage] = useState();
  const [info, setInfo] = useState();
  const [role, setRole] = useState();
  const [showSplash, setShowSplash] = useState(true);
  const [canResolveComplaints, setCanResolveComplaints] = useState(false);
  const [canViewControlCenter, setCanViewControlCenter] = useState(false);
  const [canViewInternalRequests, setCanViewInternalRequests] = useState(false);
  const [canViewAccountingReview, setCanViewAccountingReview] = useState(false);
  const [canViewTransferSponsorship, setCanViewTransferSponsorship] = useState(true);
  const [hoveredMenu, setHoveredMenu] = useState<{ id: number, top: number, label: string, subItems: any[] } | null>(null);

  const activeMenu = useMemo(
    () =>
      menuItems.find(
        (menu) =>
          menu.link === router.pathname ||
          menu.subItems?.some((subItem) => subItem.link === router.pathname)
      ),
    [router.pathname]
  );

  const wrapperClasses = classNames(
    "bg-[#1a4d4f] text-white sticky top-0 h-[100vh] flex flex-col shadow-xl transition-width duration-500 ease-in-out font-inter flex-shrink-0 relative z-50",
    {
      "w-80": !toggleCollapse,
      "w-20": toggleCollapse,
    }
  );

  const getNavItemClasses = useCallback(
    (menu: MenuItem) => {
      return classNames(
        "flex items-center px-4 mx-3 rounded-xl hover:bg-teal-700/60 transition-all duration-300 ease-in-out cursor-pointer group",
        {
          "py-1 my-1": !toggleCollapse,
          "py-1.5 my-1 justify-center": toggleCollapse,
          "bg-teal-600/70 shadow-md": activeMenu?.id === menu.id,
        }
      );
    },
    [activeMenu, toggleCollapse]
  );

  const getSubNavItemClasses = useCallback(
    (subItem: SubMenuItem) => {
      return classNames(
        `flex ${Style["tajawal-regular"]} items-center px-8 py-2 mx-3 my-1 rounded-lg hover:bg-teal-700/40 transition-all duration-300 ease-in-out`,
        {
          "bg-teal-600/40": router.pathname === subItem.link,
        }
      );
    },
    [router.pathname]
  );

  const handleLogout = async () => {
    try {
      const response = await fetch("/api/logout", {
        method: "POST",
      });
      if (response.status === 200) {
        router.push("/login");
      } else {
        console.error("Logout failed");
      }
    } catch (error) {
      console.error("Error during logout:", error);
    }
  };

  const handleSidebarToggle = useCallback(() => {
    setToggleCollapse((prevState) => !prevState);
  }, [setToggleCollapse]);

  const toggleSubMenu = useCallback((menuId: number) => {
    setOpenMenu((prev) => (prev === menuId ? null : menuId));
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("token")) router.push("/admin/login");
    try {
      const token = localStorage.getItem("token");
      if (!token) {
        router.push("/admin/login");
        return;
      }
      const info = jwtDecode(token) as any;
      console.log("Decoded JWT:", info);
      // if (isJwtExpired(token)) return router.push("/admin/login");
      setImage(info.picture);
      setInfo(info.username);
      setRole(info.role);
    } catch (error) {
      console.error("Error decoding token:", error);  
      router.push("/admin/login");
    }
  }, []);

  useEffect(() => {
    // جلب صلاحيات المستخدم
    const fetchUserPermissions = async () => {
      try {
        const token = localStorage.getItem("token");
        const headers: any = {};
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }
        const response = await fetch("/api/auth/me", { headers });
        if (response.ok) {
          const data = await response.json();
          const permissions = data.user?.permissions || {};
          const isOwner = String(data.user?.role || '').toLowerCase() === 'owner' || String(data.user?.role || '') === 'مالك';
          // التحقق من صلاحية حل الشكاوى
          const canResolve = isOwner || !!permissions?.["إدارة الشكاوى"]?.["حل"];
          setCanResolveComplaints(canResolve);
          const canViewCC = isOwner || !!permissions?.["مركز الرقابة"]?.["عرض"];
          setCanViewControlCenter(canViewCC);
          setCanViewInternalRequests(permissions?.["الطلبات الداخلية"]?.["عرض"] === true);
          const canViewAccReview = isOwner || !!permissions?.["إدارة المحاسبة"]?.["عرض صفحة المراجعة"] || !!permissions?.["إدارة المحاسبة"]?.["عرض صفحة المراجعة "];
          setCanViewAccountingReview(canViewAccReview);
          const canViewTransfers = isOwner || !!permissions?.["معاملات نقل الكفالة"]?.["عرض"];
          setCanViewTransferSponsorship(canViewTransfers);
          console.log('Sidebar permissions loaded:', { role: data.user?.role, isOwner, canViewAccReview, canViewTransfers });
        }
      } catch (error) {
        console.error("Error fetching user permissions:", error);
      }
    };
    fetchUserPermissions();
  }, []);

  useEffect(() => {
    // تشغيل تأثير splash لمدة 3 ثواني
    const timer = setTimeout(() => {
      setShowSplash(false);
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

 return (
  <div className={wrapperClasses}>
    {/* نتوء فتح وإغلاق القائمة الجانبية (Tab) */}
    <button
      onClick={handleSidebarToggle}
      className="absolute top-1/2 -translate-y-1/2 -left-5 w-5 h-14 bg-[#1a4d4f] rounded-l-lg border-y border-l border-teal-700/50 flex items-center justify-center shadow-[-3px_0_8px_rgba(0,0,0,0.15)] hover:bg-teal-700/90 transition-all duration-300 cursor-pointer z-50 outline-none focus:outline-none focus-visible:outline-none"
      aria-label={toggleCollapse ? "Expand sidebar" : "Collapse sidebar"}
    >
      <CollapsIcon className={classNames("w-3 h-3 text-white transition-transform duration-300", { "rotate-180": !toggleCollapse })} />
    </button>

    <div className="flex flex-col relative h-full overflow-hidden">

      {/* Header Section */}
      <div className="flex items-center justify-center relative p-4 shrink-0 border-b border-teal-700/30">
        {!toggleCollapse ? (
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              {/* Splash effect - يظهر لمدة 3 ثواني */}
              {showSplash && (
                <>
                  <div className="absolute -inset-4 rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-teal-500 opacity-80 blur-xl animate-ping" style={{ animationDuration: '1s' }}></div>
                  <div className="absolute -inset-3 rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-teal-500 opacity-70 blur-lg animate-pulse" style={{ animationDuration: '1.5s' }}></div>
                  <div className="absolute -inset-2 rounded-full bg-gradient-to-r from-teal-300 via-cyan-300 to-teal-400 opacity-60 blur-md animate-pulse" style={{ animationDuration: '2s' }}></div>
                </>
              )}
              {/* Glow effect - ثابت بدون نبض */}
              <div className="absolute -inset-1 rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-teal-500 opacity-60 blur-md"></div>
              <div className="absolute -inset-0.5 rounded-full bg-gradient-to-r from-teal-300 via-cyan-300 to-teal-400 opacity-40 blur-sm"></div>
              <img
                src={image ? image : "/images/favicon.ico"}
                alt="Profile"
                className="relative rounded-full w-20 h-20 object-cover ring-4 ring-teal-400/70 shadow-2xl shadow-teal-500/40 transition-all duration-300 hover:ring-teal-300/90 hover:shadow-teal-400/60 hover:scale-105"
              />
            </div>
            <div className="flex flex-col items-center mt-2">
              <span className={`text-xl font-bold text-white tracking-wider drop-shadow-sm ${Style["tajawal-bold"] || ''}`}>
                وصل | WASL
              </span>
            </div>
          </div>
        ) : (
          <div className="relative">
            {/* Splash effect - يظهر لمدة 3 ثواني */}
            {showSplash && (
              <>
                <div className="absolute -inset-3 rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-teal-500 opacity-80 blur-xl animate-ping" style={{ animationDuration: '1s' }}></div>
                <div className="absolute -inset-2 rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-teal-500 opacity-70 blur-lg animate-pulse" style={{ animationDuration: '1.5s' }}></div>
                <div className="absolute -inset-1.5 rounded-full bg-gradient-to-r from-teal-300 via-cyan-300 to-teal-400 opacity-60 blur-md animate-pulse" style={{ animationDuration: '2s' }}></div>
              </>
            )}
            {/* Glow effect - ثابت بدون نبض */}
            <div className="absolute -inset-1 rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-teal-500 opacity-60 blur-md"></div>
            <div className="absolute -inset-0.5 rounded-full bg-gradient-to-r from-teal-300 via-cyan-300 to-teal-400 opacity-40 blur-sm"></div>
            <img
              src={image || "/images/favicon.ico"}
              alt="Profile"
              className="relative rounded-full w-12 h-12 object-cover ring-3 ring-teal-400/70 shadow-2xl shadow-teal-500/40 transition-all duration-300 hover:ring-teal-300/90 hover:shadow-teal-400/60 hover:scale-105"
            />
          </div>
        )}
      </div>

      {/* Menu Items */}
      <nav className="flex flex-col mt-3 flex-1 min-h-0 overflow-y-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {menuItems
          .filter((menu): menu is MenuItem => {
            // إخفاء خيار الشكاوى إذا لم يكن لدى المستخدم صلاحية حل الشكاوى
            if (menu.id === 11 && !canResolveComplaints) {
              return false;
            }
            if (menu.id === 15 && !canViewControlCenter) {
              return false;
            }
            if (menu.id === 16 && !canViewInternalRequests) {
              return false;
            }
            return true;
          })
          .map((menuItem) => {
          const { icon: Icon, subItems, ...menu } = menuItem;
          const validSubItems = subItems?.filter((subItem) => {
            if (subItem.link === '/admin/accounting-review' && !canViewAccountingReview) return false;
            if (subItem.link === '/admin/transfersponsorship' && !canViewTransferSponsorship) return false;
            return true;
          });
          const classes = getNavItemClasses(menuItem as MenuItem);
          const isOpen = openMenu === menuItem.id;

          return (
            <div 
              key={menu.id} 
              className="relative"
              onMouseEnter={(e) => {
                if (toggleCollapse) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  let top = rect.top;
                  
                  if (validSubItems && validSubItems.length > 0) {
                    const estimatedHeight = validSubItems.length * 40 + 40; // ~40px per item + header height
                    if (top + estimatedHeight > window.innerHeight) {
                      top = window.innerHeight - estimatedHeight - 10;
                    }
                    if (top < 10) top = 10;
                  }
                  
                  setHoveredMenu({ id: menu.id, top: top, label: menu.label, subItems: validSubItems || [] });
                }
              }}
              onMouseLeave={() => setHoveredMenu(null)}
            >
              <div
                className={classes}
                onClick={() => validSubItems && toggleSubMenu(menu.id)}
              >
                {menu.link ? (
                  <Link href={menu.link}>
                    <a className={`flex ${Style["tajawal-medium"]} items-center w-full h-full`}>
                      <Icon className={classNames("shrink-0 group-hover:scale-110 transition-transform duration-200", toggleCollapse ? "w-6 h-6" : "w-5 h-5")} />
                      {!toggleCollapse && (
                        <div className="flex items-center justify-between flex-1">
                          <span className={`text-md font-medium mr-4 ml-3 ${Style["tajawal-medium"]}`}>
                            {menu.label}
                          </span>
                          {validSubItems && validSubItems.length > 0 && (
                            <FaChevronDown
                              className={classNames(
                                "w-4 h-4 transition-transform duration-500 text-white mr-2",
                                {
                                  "rotate-180": isOpen,
                                }
                              )}
                            />
                          )}
                        </div>
                      )}
                    </a>
                  </Link>
                ) : (
                  <div className="flex items-center w-full h-full">
                    <Icon className={classNames("shrink-0 group-hover:scale-110 transition-transform duration-200", toggleCollapse ? "w-6 h-6" : "w-5 h-5")} />
                    {!toggleCollapse && (
                      <div className="flex items-center justify-between flex-1">
                        <span className={`text-md font-medium mr-4 ml-3 ${Style["tajawal-medium"]}`}>
                          {menu.label}
                        </span>
                        {validSubItems && validSubItems.length > 0 && (
                          <FaChevronDown
                            className={classNames(
                              "w-4 h-4 transition-transform duration-500 text-teal-200 mr-2",
                              {
                                "rotate-180": isOpen,
                              }
                            )}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Submenu Items */}
              {!toggleCollapse && validSubItems && validSubItems.length > 0 && isOpen && (
                <div
                  className="overflow-hidden transition-all duration-500 ease-in-out"
                  style={{
                    maxHeight: isOpen ? `${validSubItems.length * 60}px` : "0px",
                  }}
                >
                  {validSubItems.map((subItem) => {
                    const isTestModeItem = subItem.id === 99;
                    const isTestMode = isTestModeItem && typeof window !== 'undefined' && window.location.hostname.includes('wasltester');
                    const isLocalhost = isTestModeItem && typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

                    return (
                    <div
                      key={subItem.id}
                      className={`${getSubNavItemClasses(subItem)} ${isLocalhost ? 'opacity-50 cursor-not-allowed' : ''}`}
                      {...(isTestModeItem ? {
                        onClick: (e) => {
                          e.preventDefault();
                          if (isLocalhost) return;
                          const targetDomain = isTestMode ? 'https://wasl.rawaes.com' : 'https://wasltester.rawaes.com';
                          const token = localStorage.getItem('token');
                          const currentPath = router.pathname;
                          if (token) {
                            window.location.href = `${targetDomain}/api/sso?token=${encodeURIComponent(token)}&redirect=${encodeURIComponent(currentPath)}`;
                          } else {
                            window.location.href = targetDomain;
                          }
                        },
                        style: isTestMode ? { backgroundColor: 'rgba(74, 222, 128, 0.2)' } : {},
                        title: isLocalhost ? 'وضع الاختبار غير متاح محلياً' : ''
                      } : {})}
                    >
                      {isTestModeItem ? (
                        <a className="flex items-center w-full h-full" href="#">
                          <span className={`text-md font-semibold ${Style["tajawal-medium"]} ${isTestMode ? 'text-green-300' : ''}`}>
                            {isTestMode ? 'الخروج من وضع الاختبار' : subItem.label}
                          </span>
                        </a>
                      ) : (
                      <Link href={subItem.link}>
                        <a className="flex items-center w-full h-full">
                          <span className={`text-md font-semibold ${Style["tajawal-medium"]}`}>
                            {subItem.label}
                          </span>
                        </a>
                      </Link>
                      )}
                    </div>
                  )})}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Flyout Portal Menu (outside overflow boundaries) */}
      {hoveredMenu && toggleCollapse && (
        <div 
          className="fixed z-[9999] bg-[#1a4d4f] border border-teal-700 shadow-2xl rounded-l-lg rounded-br-lg w-auto min-w-[140px] py-2"
          style={{ top: hoveredMenu.top, right: '80px' }}
          onMouseEnter={() => setHoveredMenu(hoveredMenu)} // Keep it open when hovering into the menu
          onMouseLeave={() => setHoveredMenu(null)}
        >
          <div className={`px-4 py-1 text-teal-300 font-bold text-sm ${Style["tajawal-bold"]} ${hoveredMenu.subItems.length > 0 ? 'border-b border-teal-700/50 mb-1' : ''}`}>
            {hoveredMenu.label}
          </div>
          {hoveredMenu.subItems.length > 0 && hoveredMenu.subItems.map((subItem) => {
            const isTestModeItem = subItem.id === 99;
            const isTestMode = isTestModeItem && typeof window !== 'undefined' && window.location.hostname.includes('wasltester');
            const isLocalhost = isTestModeItem && typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

            return (
              <div key={subItem.id} className={`px-2 py-1 ${isLocalhost ? 'opacity-50 cursor-not-allowed' : ''}`}>
                {isTestModeItem ? (
                  <a 
                    href="#"
                    className="block w-full px-4 py-2 text-white hover:bg-teal-700/50 rounded transition-colors text-sm"
                    onClick={(e) => {
                      e.preventDefault();
                      if (isLocalhost) return;
                      const targetDomain = isTestMode ? 'https://wasl.rawaes.com' : 'https://wasltester.rawaes.com';
                      const token = localStorage.getItem('token');
                      const currentPath = router.pathname;
                      if (token) {
                        window.location.href = `${targetDomain}/api/sso?token=${encodeURIComponent(token)}&redirect=${encodeURIComponent(currentPath)}`;
                      } else {
                        window.location.href = targetDomain;
                      }
                    }}
                    title={isLocalhost ? 'وضع الاختبار غير متاح محلياً' : ''}
                    style={isTestMode ? { backgroundColor: 'rgba(74, 222, 128, 0.2)' } : {}}
                  >
                    <span className={`${Style["tajawal-medium"]} ${isTestMode ? 'text-green-300' : ''}`}>
                      {isTestMode ? 'الخروج من وضع الاختبار' : subItem.label}
                    </span>
                  </a>
                ) : (
                  <Link href={subItem.link}>
                    <a className={`block w-full px-4 py-2 text-white hover:bg-teal-700/50 rounded transition-colors text-sm ${Style["tajawal-medium"]}`}>
                      {subItem.label}
                    </a>
                  </Link>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* زر تسجيل الخروج مثبت أسفل */}
      <div className="shrink-0 w-full p-4 border-t border-teal-800 bg-[#1a4d4f] flex flex-col gap-3 items-end">
        {!toggleCollapse && (
          <button
            className={`flex justify-center w-full border rounded-md border-gray text-white py-3 ${Style["tajawal-regular"]}`}
            onClick={handleLogout}
          >
            تسجيل الخروج
          </button>
        )}
      </div>
    </div>
  </div>
);

};

export default Sidebar;