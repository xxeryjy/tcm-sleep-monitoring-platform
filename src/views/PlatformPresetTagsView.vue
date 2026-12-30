<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import AdminOverlay from '../components/AdminOverlay.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, reactive, ref } from 'vue';
import {
  ApiError,
  新增平台默认标签模板,
  新增机构预设标签,
  删除机构预设标签,
  更新平台默认标签模板,
  更新机构预设标签,
  获取平台默认标签模板,
  获取机构预设标签,
  获取机构列表,
} from '../api';
import type { PresetTag, PresetTagColor, Tenant } from '../types';

const 模板标签 = ref<PresetTag[]>([]);
const 机构列表 = ref<Tenant[]>([]);
const 选中机构编号 = ref('');
const 机构标签 = ref<PresetTag[]>([]);
const 正在加载 = ref(true);
const 正在加载机构标签 = ref(false);
const 正在保存 = ref(false);
const 正在切换编号 = ref<number | null>(null);
const 正在删除编号 = ref<number | null>(null);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作提示 = ref('');
const 表单错误 = ref('');
const 编辑范围 = ref<'template' | 'tenant' | null>(null);
const 编辑标签编号 = ref<number | null>(null);
const 标签表单标题 = computed(() => 编辑标签编号.value === null
  ? 编辑范围.value === 'template' ? '新增模板标签' : '新增机构标签'
  : 编辑范围.value === 'template' ? '编辑平台模板标签' : '编辑机构预设标签');
const 标签表单 = reactive({
  name: '',
  color: 'red' as PresetTagColor,
  sortOrder: 0,
  enabled: 'enabled' as 'enabled' | 'disabled',
});
const 选中机构 = computed(
  () => 机构列表.value.find((机构) => String(机构.id) === 选中机构编号.value) ?? null,
);
const 模板启用数 = computed(() => 模板标签.value.filter((标签) => 标签.enabled).length);
const 机构标签启用数 = computed(() => 机构标签.value.filter((标签) => 标签.enabled).length);
const 已使用标签数 = computed(() => 机构标签.value.filter((标签) => 标签.used).length);

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

function 颜色文本(颜色: PresetTagColor) {
  return 颜色 === 'green' ? '绿色' : '红色';
}

async function 加载页面() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const [模板结果, 机构结果] = await Promise.all([
      获取平台默认标签模板(),
      获取机构列表(),
    ]);
    模板标签.value = 模板结果.items;
    机构列表.value = 机构结果.items;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '预设标签页面加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

async function 加载机构标签() {
  操作错误.value = '';
  机构标签.value = [];
  if (!选中机构编号.value) return;
  正在加载机构标签.value = true;
  try {
    机构标签.value = (await 获取机构预设标签(Number(选中机构编号.value))).items;
  } catch (错误) {
    操作错误.value = 错误文本(错误, '机构预设标签加载失败，请稍后重试');
  } finally {
    正在加载机构标签.value = false;
  }
}

async function 切换机构并加载() {
  操作提示.value = '';
  await 加载机构标签();
}

function 打开新增(范围: 'template' | 'tenant') {
  if (范围 === 'tenant' && !选中机构编号.value) return;
  编辑范围.value = 范围;
  编辑标签编号.value = null;
  标签表单.name = '';
  标签表单.color = 'red';
  标签表单.sortOrder = (范围 === 'template' ? 模板标签.value.length : 机构标签.value.length) + 1;
  标签表单.enabled = 'enabled';
  表单错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
}

function 打开编辑(范围: 'template' | 'tenant', 标签: PresetTag) {
  编辑范围.value = 范围;
  编辑标签编号.value = 标签.id;
  标签表单.name = 标签.name;
  标签表单.color = 标签.color;
  标签表单.sortOrder = 标签.sortOrder;
  标签表单.enabled = 标签.enabled ? 'enabled' : 'disabled';
  表单错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
}

function 取消编辑() {
  编辑范围.value = null;
  编辑标签编号.value = null;
  表单错误.value = '';
}

async function 保存标签() {
  if (!编辑范围.value) return;
  正在保存.value = true;
  表单错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
  const 输入 = {
    name: 标签表单.name,
    color: 标签表单.color,
    sortOrder: Number(标签表单.sortOrder),
    enabled: 标签表单.enabled === 'enabled',
  };
  try {
    if (编辑范围.value === 'template') {
      if (编辑标签编号.value) {
        await 更新平台默认标签模板(编辑标签编号.value, 输入);
      } else {
        await 新增平台默认标签模板(输入);
      }
      模板标签.value = (await 获取平台默认标签模板()).items;
    } else {
      const 机构编号 = Number(选中机构编号.value);
      if (编辑标签编号.value) {
        await 更新机构预设标签(机构编号, 编辑标签编号.value, 输入);
      } else {
        await 新增机构预设标签(机构编号, 输入);
      }
      机构标签.value = (await 获取机构预设标签(机构编号)).items;
    }
    编辑范围.value = null;
    编辑标签编号.value = null;
    操作提示.value = '标签已保存';
  } catch (错误) {
    表单错误.value = 错误文本(错误, '标签保存失败，请检查填写内容');
  } finally {
    正在保存.value = false;
  }
}

async function 切换标签状态(范围: 'template' | 'tenant', 标签: PresetTag) {
  正在切换编号.value = 标签.id;
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 启用 = !标签.enabled;
    if (范围 === 'template') {
      await 更新平台默认标签模板(标签.id, { enabled: 启用 });
      模板标签.value = (await 获取平台默认标签模板()).items;
    } else {
      const 机构编号 = Number(选中机构编号.value);
      await 更新机构预设标签(机构编号, 标签.id, { enabled: 启用 });
      机构标签.value = (await 获取机构预设标签(机构编号)).items;
    }
    操作提示.value = 启用 ? '标签已启用' : '标签已停用';
  } catch (错误) {
    操作错误.value = 错误文本(错误, '标签状态更新失败，请稍后重试');
  } finally {
    正在切换编号.value = null;
  }
}

async function 删除机构标签(标签: PresetTag) {
  if (!选中机构编号.value || 标签.used) return;
  正在删除编号.value = 标签.id;
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 机构编号 = Number(选中机构编号.value);
    await 删除机构预设标签(机构编号, 标签.id);
    机构标签.value = (await 获取机构预设标签(机构编号)).items;
    操作提示.value = '标签已删除';
  } catch (错误) {
    操作错误.value = 错误文本(错误, '标签删除失败，请稍后重试');
  } finally {
    正在删除编号.value = null;
  }
}

onMounted(加载页面);
</script>

<template>
  <section class="page-section preset-tag-governance-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台患者标签治理</p>
        <h1>预设标签</h1>
        <p class="helper-text">
          维护平台默认标签模板与各机构预设标签。默认模板只在新机构开户时复制为初始化快照，不自动覆盖已有机构。
        </p>
      </div>
    </header>

    <div v-if="正在加载" class="panel state-box">正在加载预设标签…</div>
    <div v-else-if="加载错误" class="panel state-box">
      <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
      <AdminButton class="button" type="button" @click="加载页面">重新加载</AdminButton>
    </div>

    <template v-else>
      <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
      <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

      <section class="governance-summary preset-tag-summary" aria-label="预设标签概览">
        <article class="governance-summary-card governance-summary-primary">
          <span>平台默认模板</span>
          <strong>模板标签 {{ 模板标签.length }}</strong>
          <small>其中启用 {{ 模板启用数 }} 个</small>
        </article>
        <article class="governance-summary-card">
          <span>当前机构标签</span>
          <strong>机构标签 {{ 机构标签.length }}</strong>
          <small>{{ 选中机构 ? 选中机构.fullName : '尚未选择机构' }}</small>
        </article>
        <article class="governance-summary-card">
          <span>使用与状态</span>
          <strong>{{ 选中机构 ? `启用 ${机构标签启用数}` : '等待选择机构' }}</strong>
          <small>已使用标签 {{ 已使用标签数 }} 个，仅可停用</small>
        </article>
      </section>

      <AdminOverlay
        v-if="编辑范围"
        :title="标签表单标题"
        :busy="正在保存"
        @close="取消编辑"
      >
        <section
          class="dialog-card admin-short-form preset-tag-form-panel"
          aria-label="标签编辑表单"
        >
          <div class="preset-tag-form-heading">
            <div>
              <p class="eyebrow">{{ 编辑范围 === 'template' ? '平台默认模板' : '机构预设标签' }}</p>
              <h2>{{ 标签表单标题 }}</h2>
            </div>
            <button class="text-button" type="button" :disabled="正在保存" @click="取消编辑">关闭</button>
          </div>
          <div class="preset-tag-form-grid">
            <div class="form-field">
              <label for="preset-tag-name">标签名称</label>
              <AdminInput id="preset-tag-name" v-model="标签表单.name" type="text" maxlength="24" />
            </div>
            <div class="form-field">
              <label for="preset-tag-color">色系</label>
              <AdminSelect id="preset-tag-color" v-model="标签表单.color">
                <AdminOption value="green" label="绿色（健康/稳定）" />
                <AdminOption value="red" label="红色（需关注）" />
              </AdminSelect>
            </div>
            <div class="form-field">
              <label for="preset-tag-order">排序</label>
              <AdminInput id="preset-tag-order" v-model.number="标签表单.sortOrder" type="number" min="0" max="9999" />
            </div>
            <div class="form-field">
              <label for="preset-tag-enabled">状态</label>
              <AdminSelect id="preset-tag-enabled" v-model="标签表单.enabled">
                <AdminOption value="enabled" label="启用" />
                <AdminOption value="disabled" label="停用" />
              </AdminSelect>
            </div>
          </div>
          <span v-if="表单错误" class="field-error" role="alert">{{ 表单错误 }}</span>
          <div class="preset-tag-form-actions">
            <AdminButton class="button button-secondary" type="button" :disabled="正在保存" @click="取消编辑">
              取消
            </AdminButton>
            <AdminButton class="button button-primary" type="button" :disabled="正在保存" @click="保存标签">
              {{ 正在保存 ? '正在保存…' : '保存标签' }}
            </AdminButton>
          </div>
        </section>
      </AdminOverlay>

      <section class="panel preset-tag-panel governance-panel preset-tag-governance-panel">
        <header class="preset-tag-panel-heading">
          <div>
            <p class="eyebrow">开户初始化快照</p>
            <h2>平台默认标签模板</h2>
          </div>
          <AdminButton class="button" type="button" @click="打开新增('template')">新增模板标签</AdminButton>
        </header>
        <div class="table-wrap preset-tag-table-wrap">
          <table class="data-table preset-tag-table preset-tag-governance-table" aria-label="平台默认标签模板">
            <thead>
              <tr>
                <th scope="col">排序</th>
                <th scope="col">标签名称</th>
                <th scope="col">色系</th>
                <th scope="col">状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="标签 in 模板标签" :key="标签.id">
                <td>{{ 标签.sortOrder }}</td>
                <td><span class="strong-cell">{{ 标签.name }}</span></td>
                <td><span class="tag-color-badge" :class="`tag-color-${标签.color}`">{{ 颜色文本(标签.color) }}</span></td>
                <td>
                  <span class="status-badge" :class="标签.enabled ? 'status-enabled' : 'status-disabled'">
                    {{ 标签.enabled ? '启用' : '停用' }}
                  </span>
                </td>
                <td class="preset-tag-actions">
                  <button class="text-button" type="button" @click="打开编辑('template', 标签)">编辑</button>
                  <button
                    class="text-button"
                    type="button"
                    :disabled="正在切换编号 === 标签.id"
                    @click="切换标签状态('template', 标签)"
                  >
                    {{ 标签.enabled ? '停用' : '启用' }}
                  </button>
                </td>
              </tr>
              <tr v-if="!模板标签.length">
                <td colspan="5" class="empty-cell">暂无默认标签模板</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel preset-tag-panel governance-panel preset-tag-governance-panel">
        <header class="preset-tag-panel-heading preset-tag-tenant-heading">
          <div>
            <p class="eyebrow">机构标签配置</p>
            <h2>机构预设标签</h2>
            <p class="helper-text">查看并维护所选机构自己的标签，不影响平台默认模板或其他机构。</p>
          </div>
          <div class="preset-tag-tenant-tools">
            <div class="patient-filter-field">
              <label for="preset-tag-tenant">选择机构</label>
              <AdminSelect id="preset-tag-tenant" v-model="选中机构编号" @change="切换机构并加载">
                <AdminOption value="" label="请选择机构" />
                <AdminOption v-for="机构 in 机构列表" :key="机构.id" :value="String(机构.id)" :label="机构.fullName" />
              </AdminSelect>
            </div>
            <AdminButton
              class="button"
              type="button"
              :disabled="!选中机构 || 正在加载机构标签"
              @click="打开新增('tenant')"
            >
              新增机构标签
            </AdminButton>
          </div>
        </header>

        <div v-if="正在加载机构标签" class="state-box">正在加载机构预设标签…</div>
        <div v-else class="table-wrap">
          <table class="data-table preset-tag-table preset-tag-governance-table" aria-label="机构预设标签">
            <thead>
              <tr>
                <th scope="col">排序</th>
                <th scope="col">标签名称</th>
                <th scope="col">色系</th>
                <th scope="col">状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="标签 in 机构标签" :key="标签.id">
                <td>{{ 标签.sortOrder }}</td>
                <td><span class="strong-cell">{{ 标签.name }}</span></td>
                <td><span class="tag-color-badge" :class="`tag-color-${标签.color}`">{{ 颜色文本(标签.color) }}</span></td>
                <td>
                  <span class="status-badge" :class="标签.enabled ? 'status-enabled' : 'status-disabled'">
                    {{ 标签.enabled ? '启用' : '停用' }}
                  </span>
                  <span v-if="标签.used" class="table-subtext">已使用，仅可停用</span>
                </td>
                <td class="preset-tag-actions">
                  <button class="text-button" type="button" @click="打开编辑('tenant', 标签)">编辑</button>
                  <button
                    class="text-button"
                    type="button"
                    :disabled="正在切换编号 === 标签.id"
                    @click="切换标签状态('tenant', 标签)"
                  >
                    {{ 标签.enabled ? '停用' : '启用' }}
                  </button>
                  <button
                    v-if="!标签.used"
                    class="text-button danger-text"
                    type="button"
                    :disabled="正在删除编号 === 标签.id"
                    @click="删除机构标签(标签)"
                  >
                    {{ 正在删除编号 === 标签.id ? '正在删除…' : '删除' }}
                  </button>
                </td>
              </tr>
              <tr v-if="!选中机构编号">
                <td colspan="5" class="empty-cell">请选择机构查看预设标签</td>
              </tr>
              <tr v-else-if="!机构标签.length">
                <td colspan="5" class="empty-cell">该机构暂无预设标签</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </section>
</template>
