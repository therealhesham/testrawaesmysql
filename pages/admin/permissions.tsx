import Head from 'next/head';
import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Edit, CheckCircle, GripVertical, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion'; // For animations
import Style from 'styles/Home.module.css';
import { CheckCircleFilled, FileExcelFilled, FilePdfFilled } from '@ant-design/icons';
import Layout from 'example/containers/Layout';
import { jwtDecode } from 'jwt-decode';
import prisma from 'pages/api/globalprisma';
import { useRouter } from 'next/router';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  horizontalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
// Sortable Role Header Component
interface SortableRoleHeaderProps {
  role: any;
  index: number;
  canEditRole: (role: any) => boolean;
  onEdit: (role: any) => void;
  onDelete: (role: any) => void;
  isLoading: boolean;
  openDropdownId: number | null;
  setOpenDropdownId: (id: number | null) => void;
  currentUserRoleId: number;
  currentUserRoleName: string;
  canReorder: boolean;
}

function SortableRoleHeader({ role, index, canEditRole, onEdit, onDelete, isLoading, openDropdownId, setOpenDropdownId, currentUserRoleId, canReorder }: SortableRoleHeaderProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: `role-${index}`, disabled: !canReorder });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const isDropdownOpen = openDropdownId === role.id;
  const isCurrentUserRole = role.id === currentUserRoleId;

  return (
    <th
      ref={setNodeRef}
      style={style}
      className={`p-4 text-xl font-normal text-black relative ${isDragging ? 'ring-2 ring-teal-500' : ''}`}
    >
      <div className="flex items-center justify-center gap-2">
        {canReorder ? (
          <div
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing text-gray-400 hover:text-teal-600 transition-colors"
          >
            <GripVertical size={16} />
          </div>
        ) : (
          <div className="text-gray-300 cursor-not-allowed" title="فقط المالك يمكنه ترتيب الأدوار">
            <GripVertical size={16} />
          </div>
        )}
        <span>{role.name}</span>
        {isCurrentUserRole && (
          <span className="text-sm text-teal-600">(You)</span>
        )}
        {canEditRole(role) ? (
          <div className="relative mr-2">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setOpenDropdownId(isDropdownOpen ? null : role.id);
              }}
              className="bg-transparent border-none cursor-pointer p-1"
              disabled={isLoading}
              aria-label={`قائمة إجراءات دور ${role.name}`}
            >
              <Edit className="w-4 h-4 text-teal-800 hover:text-teal-600" />
            </button>
            {isDropdownOpen && (
              <div className="absolute left-0 top-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg z-50 min-w-[120px]">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenDropdownId(null);
                    onEdit(role);
                  }}
                  className="w-full text-right px-4 py-2 text-sm text-gray-800 hover:bg-gray-100 flex items-center gap-2 flex-row-reverse"
                >
                  <Edit className="w-4 h-4" />
                  تعديل
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenDropdownId(null);
                    onDelete(role);
                  }}
                  className="w-full text-right px-4 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2 flex-row-reverse"
                >
                  <Trash2 className="w-4 h-4" />
                  حذف
                </button>
              </div>
            )}
          </div>
        ) : (
          <span 
            className="mr-2 inline-block" 
            title={role.name?.toLowerCase() === 'owner' ? "لا يمكنك تعديل صلاحيات المالك" : "لا يمكنك تعديل هذا الدور"}
          >
            <Edit className="w-4 h-4 text-gray-400 cursor-not-allowed" />
          </span>
        )}
      </div>
    </th>
  );
}

const PermissionsManagement = ({ currentUserRoleId, currentUserRoleName }: { currentUserRoleId: number; currentUserRoleName: string }) => {
  
  // دالة للتحقق من إمكانية تعديل الدور
  const canEditRole = (role: any) => {
    const isOwner = currentUserRoleName?.toLowerCase() === 'owner';
    const isTargetOwner = role.name?.toLowerCase() === 'owner';
    
    // Owner يقدر يعدل أي حد بما فيه نفسه
    if (isOwner) return true;
    
    // Manager مش يقدر يعدل Owner
    if (isTargetOwner) return false;
    
    // Manager يقدر يعدل أي حد تاني ما عدا Owner
    return true;
  };

  // دالة للتحقق من إمكانية ترتيب الأدوار (فقط owner)
  const canReorder = currentUserRoleName?.toLowerCase() === 'owner';
  // State for modals
  const [isAddRoleModalOpen, setIsAddRoleModalOpen] = useState(false);
  const [isEditRoleModalOpen, setIsEditRoleModalOpen] = useState(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isDeleteConfirmModalOpen, setIsDeleteConfirmModalOpen] = useState(false);
  const [isErrorModalOpen, setIsErrorModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<(() => Promise<void>) | null>(null); // To store the action to confirm
  const [roleToDelete, setRoleToDelete] = useState<any>(null);
  const [openDropdownId, setOpenDropdownId] = useState<number | null>(null);
  const router = useRouter();
  // State for data
  const [roles, setRoles] = useState<any[]>([]);
  const [selectedRole, setSelectedRole] = useState<any>(null);
  const [newRole, setNewRole] = useState<{ name: string; permissions: any }>({ name: '', permissions: {} });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Helper function to show error in modal
  const showError = (errorMessage: string) => {
    setError(errorMessage);
    setIsErrorModalOpen(true);
  };

  // Permission sections and items
  const permissionSections = [
    'إدارة الطلبات',
    'إدارة العملاء',
    'إدارة العاملات',
    'معاملات نقل الكفالة',
    'شؤون الاقامة',
    'إدارة الوصول و المغادرة',
    'إدارة المحاسبة',
    'الطلبات الداخلية',
    'إدارة التقارير',
    'إدارة المستخدمين',
    'إدارة القوالب',
    'إدارة التايم لاين',
    'إدارة المهن',
    'إدارة المكاتب الخارجية',
    'إدارة الصلاحيات',
    'إدارة الشكاوى',
    'إدارة الإشعارات',
    'مركز الرقابة',
  ];
  
  // دالة لإرجاع الصلاحيات المناسبة لكل قسم
  const getPermissionItems = (section: string) => {
    // قسم معاملات نقل الكفالة له صلاحيات: عرض، إنشاء، تعديل، حذف
    if (section === 'معاملات نقل الكفالة') {
      return ['عرض', 'إنشاء', 'تعديل', 'حذف'];
    }
    // قسم الشكاوى له صلاحيات مختلفة
    if (section === 'إدارة الشكاوى') {
      return [ 'حل'];
    }
    // مركز الرقابة يحتاج فقط لصلاحية العرض
    if (section === 'مركز الرقابة') {
      return ['عرض'];
    }
    // قسم الإشعارات له خيارات مختلفة
    if (section === 'إدارة الإشعارات') {
      return [
        'اشعارات الطلب الجديد - موقع وايميل',
        'اشعارات الطلب الجديد - sms',
        'اشعارات ترحيل القيود المالية - موقع وايميل',
        'اشعارات انتهاء ضمان عاملات السكن - موقع وايميل',
        'اشعارات انخفاض رصيد العهدة - موقع وايميل',
        'اشعارات تغذية العهدة - موقع وايميل'
      ];
    }
    // قسم المحاسبة
    if (section === 'إدارة المحاسبة') {
      return ['عرض', 'إضافة', 'تغذية العهدة', 'تعديل', 'حذف', 'عرض صفحة المراجعة', 'إدارة بطاقات المصروفات', 'إدارة قائمة أنواع المصروفات'];
    }
    // قسم الطلبات الداخلية (التشغيل والمحاسبة)
    if (section === 'الطلبات الداخلية') {
      return ['عرض', 'إنشاء', 'اعتماد/تنفيذ', 'حذف'];
    }
    // باقي الأقسام لها الصلاحيات الافتراضية
    return ['عرض', 'إضافة', 'تعديل', 'حذف'];
  };

  // Drag and Drop sensors
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Fetch roles
  const fetchRoles = async () => {
    setIsLoading(true);
    try {
      const response = await axios.get('/api/roles');
      // الأدوار مرتبة بالفعل من API حسب order
      setRoles(response.data);
    } catch (error) {
      showError('فشل في جلب الأدوار. حاول مرة أخرى.');
      console.error('Error fetching roles:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Handle drag end for roles
  const handleRolesDragEnd = async (event: DragEndEvent) => {
    // التحقق من أن المستخدم هو owner فقط
    if (!canReorder) {
      showError('فقط المالك يمكنه ترتيب الأدوار');
      return;
    }

    const { active, over } = event;

    if (over && active.id !== over.id) {
      const activeIndex = parseInt(active.id.toString().split('-')[1]);
      const overIndex = parseInt(over.id.toString().split('-')[1]);

      const newRoles = arrayMove(roles, activeIndex, overIndex);
      setRoles(newRoles);

      // حفظ الترتيب الجديد في قاعدة البيانات
      try {
        const updates = newRoles.map((role: any, index: number) => ({
          id: role.id,
          order: index + 1, // order يبدأ من 1
        }));

        await axios.put('/api/roles/update-order', { roles: updates });
      } catch (error) {
        const errorMessage = (error as any).response?.data?.error || 'فشل في حفظ ترتيب الأدوار. حاول مرة أخرى.';
        showError(errorMessage);
        console.error('Error updating roles order:', error);
        // إعادة تحميل الأدوار في حالة الخطأ
        fetchRoles();
      }
    }
  };

  // Initial data fetch
  useEffect(() => {
    fetchRoles();
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (openDropdownId !== null) {
        setOpenDropdownId(null);
      }
    };

    if (openDropdownId !== null) {
      document.addEventListener('click', handleClickOutside);
    }

    return () => {
      document.removeEventListener('click', handleClickOutside);
    };
  }, [openDropdownId]);

  // Handle role form submission
  const handleAddRole = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await axios.post('/api/roles', newRole);
      setIsAddRoleModalOpen(false);
      setNewRole({ name: '', permissions: {} });
      setIsConfirmModalOpen(false);
      fetchRoles();
    } catch (error) {
      showError('فشل في إضافة المسمى الوظيفي. حاول مرة أخرى.');
      console.error('Error adding role:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleEditRole = async () => {
    if (!selectedRole) return;
    setIsLoading(true);
    setError(null);
    try {
      await axios.put(`/api/roles/${selectedRole.id}`, {...newRole, id:selectedRole.id});
      setIsEditRoleModalOpen(false);
      setNewRole({ name: '', permissions: {} });
      setSelectedRole(null);
      setIsConfirmModalOpen(false);
      fetchRoles();
    } catch (error) {
      showError((error as any).response?.data?.error || 'فشل في تعديل المسمى الوظيفي. حاول مرة أخرى.');
      console.error('Error editing role:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteRole = async () => {
    if (!roleToDelete) return;
    setIsLoading(true);
    setError(null);
    try {
      await axios.delete(`/api/roles/${roleToDelete.id}`);
      setIsDeleteConfirmModalOpen(false);
      setRoleToDelete(null);
      fetchRoles();
    } catch (error) {
      showError((error as any).response?.data?.error || 'فشل في حذف المسمى الوظيفي. حاول مرة أخرى.');
      console.error('Error deleting role:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Handle permission checkbox changes
  const handlePermissionChange = (section: string, permission: string, checked: boolean) => {
    setNewRole((prev) => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [section]: {
          ...(prev.permissions[section] || {}),
          [permission]: checked,
        },
      },
    }));
  };

  // Mock export functions
  const handleExportExcel = () => console.log('Export to Excel');
  const handleExportPDF = () => console.log('Export to PDF');

  // Handle confirmation
  const handleConfirm = async () => {
    if (confirmAction) {
      await confirmAction();
    }
  };
  const openNewJobModal = () => {
    //يمسح بيانات المسمى الوظيفي القديمة
    setNewRole({ name: '', permissions: {} });
    setIsAddRoleModalOpen(true);

  };

  return (
    <Layout>
      <div className={`min-h-screen bg-gray-100 font-tajawal p-8 dir-rtl ${Style["tajawal-regular"]}`}>
        <Head>
          <title>إدارة الصلاحيات</title>
        </Head>
        <section className="max-w-7xl mx-auto">
          <div className="flex justify-between items-center mb-6">
            <h1 className="text-3xl font-normal text-black">إدارة الصلاحيات</h1>
            <div className="flex gap-4">
              <button
                onClick={() => openNewJobModal()}
                className="flex items-center gap-2 bg-teal-800 text-white px-4 py-2 rounded-md text-sm hover:bg-teal-700"
                disabled={isLoading}
              >
                إضافة مسمى وظيفي
              </button>
            </div>
          </div>
          <div className="border border-gray-300 rounded-md bg-white p-6">
            <div className="flex justify-end gap-2 mb-6">
              {/* <button
                onClick={handleExportPDF}
                className="flex items-center gap-2 bg-teal-800 text-white px-3 py-2 rounded-md text-xs hover:bg-teal-700"
                disabled={isLoading}
              >
                <FilePdfFilled />
                PDF
              </button>
              <button
                onClick={handleExportExcel}
                className="flex items-center gap-2 bg-teal-800 text-white px-3 py-2 rounded-md text-xs hover:bg-teal-700"
                disabled={isLoading}
              >
                <FileExcelFilled />
                Excel
              </button> */}
            </div>
            <table className="w-full border-collapse text-center">
              <thead>
                <DndContext
                  sensors={canReorder ? sensors : []}
                  collisionDetection={closestCenter}
                  onDragEnd={handleRolesDragEnd}
                >
                  <SortableContext
                    items={roles.map((_, index) => `role-${index}`)}
                    strategy={horizontalListSortingStrategy}
                    disabled={!canReorder}
                  >
                    <tr className="bg-gray-200 border-b border-gray-300">
                      <th className="p-4 text-xl font-normal text-black min-w-8">القسم</th>
                      {roles.map((role, index) => (
                        <SortableRoleHeader
                          key={role.id}
                          role={role}
                          index={index}
                          canEditRole={canEditRole}
                          onEdit={(role) => {
                            setSelectedRole(role);
                            setNewRole({ name: role.name, permissions: role.permissions || {} });
                            setIsEditRoleModalOpen(true);
                          }}
                          onDelete={(role) => {
                            setRoleToDelete(role);
                            setIsDeleteConfirmModalOpen(true);
                          }}
                          isLoading={isLoading}
                          openDropdownId={openDropdownId}
                          setOpenDropdownId={setOpenDropdownId}
                          currentUserRoleId={currentUserRoleId}
                          currentUserRoleName={currentUserRoleName}
                          canReorder={canReorder}
                        />
                      ))}
                    </tr>
                  </SortableContext>
                </DndContext>
              </thead>
              <tbody>
                {permissionSections.map((section) => (
                  <React.Fragment key={section}>
                    <tr className="bg-white border-y border-gray-300">
                      <td colSpan={roles.length + 1} className="p-5 text-center">
                        <div className="flex items-center gap-2 text-xl font-normal text-gray-800 text-center justify-center">
                          {section}
                        </div>
                      </td>
                    </tr>
                    {getPermissionItems(section).map((perm, idx) => (
                      <tr key={idx} className="bg-gray-200 border-gray-300">
                        <td className="p-4 text-black text-center min-w-8">{perm}</td>
                        {roles.map((role) => (
                          <td key={role.id} className="py-4 px-4 text-center">
                            {role?.permissions?.[section]?.[perm] ? (
                              <CheckCircleFilled className="text-teal-800" />
                            ) : null}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Add Role Modal */}
        <AnimatePresence>
          {isAddRoleModalOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
              role="dialog"
              aria-labelledby="add-role-title"
              aria-modal="true"
              onClick={() => setIsAddRoleModalOpen(false)}
            >
              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.8, opacity: 0 }}
                className="bg-gray-200 rounded-lg p-8 max-w-4xl w-full relative"
                onClick={(e) => e.stopPropagation()}
              >
                <h1 id="add-role-title" className="text-2xl font-normal text-black mb-8 text-center">
                  إضافة مسمى وظيفي
                </h1>
                <div className="flex flex-col gap-8">
                  <div className="flex flex-col items-end gap-2">
                    <label htmlFor="job-title" className="text-sm text-gray-800">
                      المسمى الوظيفي
                    </label>
                    <input
                      type="text"
                      id="job-title"
                      placeholder="ادخل المسمى الوظيفي"
                      value={newRole.name}
                      onChange={(e) => setNewRole({ ...newRole, name: e.target.value })}
                      className="w-full bg-gray-200 border border-gray-300 rounded p-3 text-center text-sm"
                      disabled={isLoading}
                      aria-required="true"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-8">
                    {permissionSections
                      .filter((section) => {
                        // إخفاء قسم "إدارة الصلاحيات" عن غير الـ owner
                        if (section === 'إدارة الصلاحيات' && currentUserRoleName?.toLowerCase() !== 'owner') {
                          return false;
                        }
                        return true;
                      })
                      .map((section) => (
                        <div
                          key={section}
                          className="border border-gray-300 rounded p-4 bg-gray-200 flex flex-col items-center gap-4"
                        >
                          <div className="bg-gray-200 border border-gray-300 rounded px-3 py-1 text-sm text-gray-800">
                            {section}
                          </div>
                          <div className="flex flex-col gap-2 w-full">
                            {getPermissionItems(section).map((perm) => (
                              <label
                                key={perm}
                                className="flex items-center justify-center gap-2 flex-row-reverse text-sm text-gray-800 w-full"
                              >
                                <span className="flex-1 text-right">{perm}</span>
                                <input
                                  type="checkbox"
                                  checked={newRole.permissions[section]?.[perm] || false}
                                  onChange={(e) => handlePermissionChange(section, perm, e.target.checked)}
                                  className="w-5 h-5 flex-shrink-0"
                                  disabled={isLoading}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                  <div className="flex justify-center gap-4 pt-8 border-t border-gray-300">
                    <button
                      onClick={() => {
                        setConfirmAction(() => handleAddRole);
                        setIsConfirmModalOpen(true);
                      }}
                      className="bg-teal-800 text-white px-5 py-2 rounded text-base hover:bg-teal-700"
                      disabled={isLoading}
                    >
                      {isLoading ? 'جاري الحفظ...' : 'حفظ'}
                    </button>
                    <button
                      onClick={() => setIsAddRoleModalOpen(false)}
                      className="bg-transparent text-gray-800 border border-teal-800 px-5 py-2 rounded text-base hover:bg-gray-100"
                      disabled={isLoading}
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Edit Role Modal */}
        <AnimatePresence>
          {isEditRoleModalOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
              role="dialog"
              aria-labelledby="edit-role-title"
              aria-modal="true"
              onClick={() => {
                setIsEditRoleModalOpen(false);
                setSelectedRole(null);
              }}
            >
              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.8, opacity: 0 }}
                className="bg-gray-200 rounded-lg p-8 max-w-4xl w-full relative max-h-[90vh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <h1 id="edit-role-title" className="text-2xl font-normal text-black mb-8 text-center">
                  تعديل مسمى وظيفي
                </h1>
                <div className="flex flex-col gap-8">
                  <div className="flex flex-col items-end gap-2">
                    <label htmlFor="job-title" className="text-sm text-gray-800">
                      المسمى الوظيفي
                    </label>
                    <input
                      type="text"
                      id="job-title"
                      placeholder="ادخل المسمى الوظيفي"
                      value={newRole.name}
                      onChange={(e) => setNewRole({ ...newRole, name: e.target.value })}
                      className="w-full bg-gray-200 border border-gray-300 rounded p-3 text-center text-sm"
                      disabled={isLoading}
                      aria-required="true"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-8">
                    {permissionSections
                      .filter((section) => {
                        // إخفاء قسم "إدارة الصلاحيات" عن غير الـ owner
                        if (section === 'إدارة الصلاحيات' && currentUserRoleName?.toLowerCase() !== 'owner') {
                          return false;
                        }
                        return true;
                      })
                      .map((section) => (
                        <div
                          key={section}
                          className="border border-gray-300 rounded p-4 bg-gray-200 flex flex-col items-center gap-4"
                        >
                          <div className="bg-gray-200 border border-gray-300 rounded px-3 py-1 text-sm text-gray-800">
                            {section}
                          </div>
                          <div className="flex flex-col gap-2 w-full">
                            {getPermissionItems(section).map((perm) => (
                              <label
                                key={perm}
                                className="flex items-center justify-center gap-2 flex-row-reverse text-sm text-gray-800 w-full"
                              >
                                <span className="flex-1 text-right">{perm}</span>
                                <input
                                  type="checkbox"
                                  checked={newRole.permissions[section]?.[perm] || false}
                                  onChange={(e) => handlePermissionChange(section, perm, e.target.checked)}
                                  className="w-5 h-5 flex-shrink-0"
                                  disabled={isLoading}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                  <div className="flex justify-center gap-4 pt-8 border-t border-gray-300">
                    <button
                      onClick={() => {
                        setConfirmAction(() => handleEditRole);
                        setIsConfirmModalOpen(true);
                      }}
                      className="bg-teal-800 text-white px-5 py-2 rounded text-base hover:bg-teal-700"
                      disabled={isLoading}
                    >
                      {isLoading ? 'جاري الحفظ...' : 'حفظ'}
                    </button>
                    <button
                      onClick={() => {
                        setIsEditRoleModalOpen(false);
                        setSelectedRole(null);
                      }}
                      className="bg-transparent text-gray-800 border border-teal-800 px-5 py-2 rounded text-base hover:bg-gray-100"
                      disabled={isLoading}
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Confirmation Modal */}
        <AnimatePresence>
          {isConfirmModalOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
              role="dialog"
              aria-labelledby="confirm-title"
              aria-modal="true"
            >
              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.8, opacity: 0 }}
                className="bg-gray-200 rounded-lg p-8 max-w-md w-full"
              >
                <h1 id="confirm-title" className="text-xl font-normal text-black mb-4 text-center">
                  تأكيد العملية
                </h1>
                <p className="text-sm text-gray-800 mb-6 text-center">
                  هل أنت متأكد من حفظ التغييرات؟
                </p>
                <div className="flex justify-center gap-4">
                  <button
                    onClick={handleConfirm}
                    className="bg-teal-800 text-white px-5 py-2 rounded text-base hover:bg-teal-700"
                    disabled={isLoading}
                  >
                    {isLoading ? 'جاري الحفظ...' : 'تأكيد'}
                  </button>
                  <button
                    onClick={() => setIsConfirmModalOpen(false)}
                    className="bg-transparent text-gray-800 border border-teal-800 px-5 py-2 rounded text-base hover:bg-gray-100"
                    disabled={isLoading}
                  >
                    إلغاء
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Delete Confirmation Modal */}
        <AnimatePresence>
          {isDeleteConfirmModalOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
              role="dialog"
              aria-labelledby="delete-confirm-title"
              aria-modal="true"
              onClick={() => setIsDeleteConfirmModalOpen(false)}
            >
              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.8, opacity: 0 }}
                className="bg-gray-200 rounded-lg p-8 max-w-md w-full"
                onClick={(e) => e.stopPropagation()}
              >
                <h1 id="delete-confirm-title" className="text-xl font-normal text-black mb-4 text-center">
                  تأكيد الحذف
                </h1>
                <p className="text-sm text-gray-800 mb-6 text-center">
                  هل أنت متأكد من حذف المسمى الوظيفي <strong>{roleToDelete?.name}</strong>؟<br />
                  <span className="text-red-600">هذه العملية لا يمكن التراجع عنها.</span>
                </p>
                <div className="flex justify-center gap-4">
                  <button
                    onClick={handleDeleteRole}
                    className="bg-red-600 text-white px-5 py-2 rounded text-base hover:bg-red-700"
                    disabled={isLoading}
                  >
                    {isLoading ? 'جاري الحذف...' : 'حذف'}
                  </button>
                  <button
                    onClick={() => {
                      setIsDeleteConfirmModalOpen(false);
                      setRoleToDelete(null);
                    }}
                    className="bg-transparent text-gray-800 border border-teal-800 px-5 py-2 rounded text-base hover:bg-gray-100"
                    disabled={isLoading}
                  >
                    إلغاء
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Error Modal */}
        <AnimatePresence>
          {isErrorModalOpen && error && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[9999]"
              role="dialog"
              aria-labelledby="error-title"
              aria-modal="true"
              onClick={() => {
                setIsErrorModalOpen(false);
                setError(null);
              }}
            >
              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.8, opacity: 0 }}
                className="bg-gray-200 rounded-lg p-8 max-w-md w-full"
                onClick={(e) => e.stopPropagation()}
              >
                <h1 id="error-title" className="text-xl font-normal text-red-600 mb-4 text-center">
                  خطأ
                </h1>
                <p className="text-sm text-gray-800 mb-6 text-center">
                  {error}
                </p>
                <div className="flex justify-center">
                  <button
                    onClick={() => {
                      setIsErrorModalOpen(false);
                      setError(null);
                    }}
                    className="bg-teal-800 text-white px-5 py-2 rounded text-base hover:bg-teal-700"
                  >
                    موافق
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Layout>
  );
};

export default PermissionsManagement;

export async function getServerSideProps({ req }: any) {
  try {
    const cookieHeader = req.headers.cookie;
    let cookies: { [key: string]: string } = {};
    if (cookieHeader) {
      cookieHeader.split(';').forEach((cookie: string) => {
        const [key, value] = cookie.trim().split('=');
        cookies[key] = decodeURIComponent(value);
      });
    }

    if (!cookies.authToken) {
      return {
        redirect: { destination: '/admin/login', permanent: false },
      };
    }

    const token = jwtDecode(cookies.authToken) as any;
    const findUser = await prisma.user.findUnique({
      where: { id: token.id },
      include: { role: true },
    });

    // التحقق من أن المستخدم موجود
    if (!findUser) {
      return {
        redirect: { destination: '/admin/home', permanent: false },
      };
    }

    const userRoleName = findUser?.role?.name?.toLowerCase();
    const userPermissions = findUser?.role?.permissions as any;
    
    // Owner يدخل دائماً - أو المستخدم لديه صلاحية "عرض" في "إدارة الصلاحيات"
    const isOwner = userRoleName === 'owner';
    const hasPermissionAccess = userPermissions?.['إدارة الصلاحيات']?.['عرض'] === true;
    
    if (!isOwner && !hasPermissionAccess) {
      return {
        redirect: { destination: '/admin/home', permanent: false },
      };
    }

    return { 
      props: { 
        currentUserRoleId: findUser.roleId,
        currentUserRoleName: findUser.role?.name || ''
      } 
    };
  } catch (err) {
    console.error('Authorization error:', err);
    return {
      redirect: { destination: '/admin/home', permanent: false },
    };
  }
}
