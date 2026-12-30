<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { onBeforeUnmount, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { 保护未保存表单 } from '../unsaved';
import { ApiError, 创建机构 } from '../api';
import type { Tenant, TenantStatus } from '../types';

const 属性 = defineProps<{ modal?: boolean }>();
const 发出 = defineEmits<{ saved: [tenant: Tenant]; cancel: [] }>();
const 正在提交 = defineModel<boolean>('busy', { default: false });
const 路由 = useRouter();
const 表单 = reactive({
  fullName: '',
  shortName: '',
  contactName: '',
  contactMobile: '',
  status: 'enabled' as TenantStatus,
  remark: '',
});
const Logo文件 = ref<File | null>(null);
const Logo预览地址 = ref('');
const 字段错误 = ref<Record<string, string>>({});
const 提交错误 = ref('');
let 已保存 = false;
const 初始表单 = JSON.stringify(表单);
保护未保存表单(() => !已保存 && (JSON.stringify(表单) !== 初始表单 || Logo文件.value !== null));
const 允许的Logo类型 = ['image/png', 'image/jpeg', 'image/webp'];
const 最大Logo大小 = 5 * 1024 * 1024;

function 处理Logo选择(事件: Event) {
  const 输入框 = 事件.target as HTMLInputElement;
  const 文件 = 输入框.files?.[0] ?? null;
  清除Logo预览();
  删除字段错误('logo');
  if (!文件) {
    Logo文件.value = null;
    return;
  }
  if (!允许的Logo类型.includes(文件.type)) {
    Logo文件.value = null;
    输入框.value = '';
    字段错误.value.logo = 'Logo 仅支持 PNG、JPG、JPEG、WebP 图片';
    return;
  }
  if (文件.size > 最大Logo大小) {
    Logo文件.value = null;
    输入框.value = '';
    字段错误.value.logo = 'Logo 不能超过 5MB';
    return;
  }
  Logo文件.value = 文件;
  Logo预览地址.value = URL.createObjectURL(文件);
}

function 清除Logo预览() {
  if (Logo预览地址.value) {
    URL.revokeObjectURL(Logo预览地址.value);
    Logo预览地址.value = '';
  }
}

function 删除字段错误(字段: string) {
  if (字段错误.value[字段]) {
    const 新错误 = { ...字段错误.value };
    delete 新错误[字段];
    字段错误.value = 新错误;
  }
}

function 校验表单() {
  const 错误: Record<string, string> = {};
  if (!表单.fullName.trim()) 错误.fullName = '请填写机构全称';
  else if (表单.fullName.trim().length > 30) 错误.fullName = '机构全称不能超过 30 个字';
  if (!表单.shortName.trim()) 错误.shortName = '请填写机构简称';
  else if (表单.shortName.trim().length > 32) 错误.shortName = '机构简称不能超过 32 个字';
  if (!表单.contactName.trim()) 错误.contactName = '请填写联系人姓名';
  else if (表单.contactName.trim().length > 30) 错误.contactName = '联系人姓名不能超过 30 个字';
  if (!表单.contactMobile.trim()) 错误.contactMobile = '请填写联系人手机号';
  else if (!/^1[3-9]\d{9}$/.test(表单.contactMobile.trim())) {
    错误.contactMobile = '请输入正确的中国大陆手机号';
  }
  if (表单.remark.trim().length > 500) 错误.remark = '备注不能超过 500 个字';
  if (!Logo文件.value) 错误.logo = 错误.logo || '请上传机构 Logo';
  字段错误.value = 错误;
  return Object.keys(错误).length === 0;
}

async function 提交创建() {
  if (正在提交.value) return;
  提交错误.value = '';
  if (!校验表单()) {
    提交错误.value = '请检查表单中的必填项和格式';
    return;
  }

  const 请求表单 = new FormData();
  请求表单.append('fullName', 表单.fullName.trim());
  请求表单.append('shortName', 表单.shortName.trim());
  请求表单.append('contactName', 表单.contactName.trim());
  请求表单.append('contactMobile', 表单.contactMobile.trim());
  请求表单.append('status', 表单.status);
  请求表单.append('remark', 表单.remark.trim());
  if (Logo文件.value) 请求表单.append('logo', Logo文件.value, Logo文件.value.name);

  正在提交.value = true;
  try {
    const { item } = await 创建机构(请求表单);
    已保存 = true;
    if (属性.modal) 发出('saved', item);
    else {
      sessionStorage.setItem('tenant_created', '1');
      await 路由.push('/tenants');
    }
  } catch (错误) {
    if (错误 instanceof ApiError) {
      提交错误.value = 错误.message;
      if (错误.fieldErrors) 字段错误.value = { ...字段错误.value, ...错误.fieldErrors };
    } else {
      提交错误.value = '机构创建失败，请稍后重试';
    }
  } finally {
    正在提交.value = false;
  }
}

onBeforeUnmount(清除Logo预览);
</script>

<template>
  <section class="page-section tenant-create-page" :class="{ 'dialog-card tenant-create-modal-body': modal }">
    <header class="page-heading">
      <div>
        <p class="eyebrow">机构开户</p>
        <h2 v-if="modal">新建机构</h2>
        <h1 v-else>新建机构</h1>
        <p class="helper-text">填写机构基础资料、联系方式和品牌标识。</p>
      </div>
      <RouterLink v-if="!modal" class="button" to="/tenants">返回机构列表</RouterLink>
    </header>

    <form class="panel form-panel" @submit.prevent="提交创建" novalidate>
      <div v-if="提交错误" class="alert alert-error" role="alert">{{ 提交错误 }}</div>

      <div class="form-grid">
        <div class="field">
          <label for="fullName">机构全称<span class="required-mark" aria-hidden="true">*</span></label>
          <AdminInput
            id="fullName"
            v-model="表单.fullName"
            name="fullName"
            type="text"
            maxlength="30"
            placeholder="例如：和济堂中医馆"
            :aria-invalid="Boolean(字段错误.fullName)"
            @input="删除字段错误('fullName')"
          />
          <span v-if="字段错误.fullName" class="field-error">{{ 字段错误.fullName }}</span>
        </div>

        <div class="field">
          <label for="shortName">机构简称<span class="required-mark" aria-hidden="true">*</span></label>
          <AdminInput
            id="shortName"
            v-model="表单.shortName"
            name="shortName"
            type="text"
            maxlength="32"
            placeholder="例如：和济堂"
            :aria-invalid="Boolean(字段错误.shortName)"
            @input="删除字段错误('shortName')"
          />
          <span v-if="字段错误.shortName" class="field-error">{{ 字段错误.shortName }}</span>
        </div>

        <div class="field field-wide">
          <label for="logo">机构 Logo<span class="required-mark" aria-hidden="true">*</span></label>
          <div class="logo-uploader">
            <div class="logo-preview-box">
              <img v-if="Logo预览地址" :src="Logo预览地址" alt="Logo 预览" />
              <span v-else aria-hidden="true">Logo</span>
            </div>
            <div class="logo-upload-copy">
              <input
                id="logo"
                name="logo"
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                :aria-invalid="Boolean(字段错误.logo)"
                @change="处理Logo选择"
              />
              <p>支持 PNG、JPG、JPEG、WebP，单张不超过 5MB。</p>
            </div>
          </div>
          <span v-if="字段错误.logo" class="field-error">{{ 字段错误.logo }}</span>
        </div>

        <div class="field">
          <label for="contactName">联系人姓名<span class="required-mark" aria-hidden="true">*</span></label>
          <AdminInput
            id="contactName"
            v-model="表单.contactName"
            name="contactName"
            type="text"
            maxlength="30"
            placeholder="请输入联系人姓名"
            :aria-invalid="Boolean(字段错误.contactName)"
            @input="删除字段错误('contactName')"
          />
          <span v-if="字段错误.contactName" class="field-error">{{ 字段错误.contactName }}</span>
        </div>

        <div class="field">
          <label for="contactMobile">联系人手机号<span class="required-mark" aria-hidden="true">*</span></label>
          <AdminInput
            id="contactMobile"
            v-model="表单.contactMobile"
            name="contactMobile"
            type="tel"
            inputmode="numeric"
            maxlength="11"
            placeholder="请输入 11 位手机号"
            :aria-invalid="Boolean(字段错误.contactMobile)"
            @input="删除字段错误('contactMobile')"
          />
          <span v-if="字段错误.contactMobile" class="field-error">{{ 字段错误.contactMobile }}</span>
        </div>

        <div class="field">
          <label for="status">机构状态<span class="required-mark" aria-hidden="true">*</span></label>
          <AdminSelect
            id="status"
            v-model="表单.status"
            name="status"
            :aria-invalid="Boolean(字段错误.status)"
            @change="删除字段错误('status')"
          >
            <AdminOption value="enabled" label="启用" />
            <AdminOption value="disabled" label="停用" />
          </AdminSelect>
          <span v-if="字段错误.status" class="field-error">{{ 字段错误.status }}</span>
        </div>

        <div class="field field-wide">
          <label for="remark">备注</label>
          <AdminInput type="textarea"
            id="remark"
            v-model="表单.remark"
            name="remark"
            rows="4"
            maxlength="500"
            placeholder="可填写机构补充说明（选填，最多 500 字）"
            :aria-invalid="Boolean(字段错误.remark)"
            @input="删除字段错误('remark')"
           />
          <div class="field-meta">
            <span v-if="字段错误.remark" class="field-error">{{ 字段错误.remark }}</span>
            <span class="counter">{{ 表单.remark.length }} / 500</span>
          </div>
        </div>
      </div>

      <footer class="form-actions">
        <AdminButton v-if="modal" class="button button-secondary" type="button" :disabled="正在提交" @click="发出('cancel')">取消</AdminButton>
        <RouterLink v-else class="button" to="/tenants">取消</RouterLink>
        <AdminButton class="button button-primary" type="submit" :disabled="正在提交">
          {{ 正在提交 ? '正在创建…' : '创建机构' }}
        </AdminButton>
      </footer>
    </form>

    <section class="panel tenant-brand-preview" aria-label="机构品牌预览">
      <div class="tenant-preview-logo">
        <img v-if="Logo预览地址" :src="Logo预览地址" alt="机构 Logo 预览" />
        <span v-else aria-hidden="true">Logo</span>
      </div>
      <p class="eyebrow">机构端品牌预览</p>
      <h2 :title="表单.fullName || '机构全称'">{{ 表单.fullName || '机构全称' }}</h2>
      <p class="tenant-preview-short">{{ 表单.shortName || '机构简称' }}</p>
      <span class="status-badge" :class="`status-${表单.status}`">
        {{ 表单.status === 'enabled' ? '启用' : '停用' }}
      </span>
      <dl class="tenant-preview-fields">
        <div>
          <dt>联系人</dt>
          <dd>{{ 表单.contactName || '—' }}</dd>
        </div>
        <div>
          <dt>联系电话</dt>
          <dd>{{ 表单.contactMobile || '—' }}</dd>
        </div>
        <div>
          <dt>品牌说明</dt>
          <dd>{{ 表单.remark || '暂无备注' }}</dd>
        </div>
      </dl>
      <p class="helper-text">Logo 与机构名称将用于机构端侧栏和登录后的品牌展示。</p>
    </section>
  </section>
</template>
