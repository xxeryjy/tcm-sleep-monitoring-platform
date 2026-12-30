<script setup lang="ts">
import AdminOverlay from '../components/AdminOverlay.vue';
import AdminButton from '../components/AdminButton.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, reactive, ref } from 'vue';
import { ApiError, 新增设备, 更新设备, 导入设备清单, 获取设备目录, 删除全局设备 } from '../api';
import { 当前用户 } from '../auth';
import type { Device, DeviceImportResponse } from '../types';

const 设备列表 = ref<Device[]>([]);
const 是超级管理员 = computed(() => 当前用户.value?.role === 'super_admin');
const 正在加载 = ref(true);
const 正在删除编号 = ref<number | null>(null);
const 正在提交 = ref(false);
const 正在导入 = ref(false);
const 正在刷新导入后列表 = ref(false);
const 导入后列表刷新失败 = ref(false);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作提示 = ref('');
const 表单对话框显示 = ref(false);
const 编辑目标 = ref<Device | null>(null);
const 表单错误 = ref('');
const 导入错误 = ref('');
const 选中文件 = ref<File | null>(null);
const 文件输入 = ref<HTMLInputElement | null>(null);
const 表单 = reactive({ mac: '', model: '', name: '' });
const 设备关键词 = ref('');
const 机构占用筛选 = ref<'all' | 'occupied' | 'unoccupied'>('all');
const 导入结果 = ref<DeviceImportResponse | null>(null);
const 待删除设备 = ref<Device | null>(null);
const 已占用数 = computed(() => 设备列表.value.filter((设备) => Boolean(设备.importedTenant)).length);
const 未占用数 = computed(() => 设备列表.value.length - 已占用数.value);
const 筛选后设备 = computed(() => {
  const 关键词 = 设备关键词.value.trim().toLowerCase();
  return 设备列表.value.filter((设备) => {
    if (机构占用筛选.value === 'occupied' && !设备.importedTenant) return false;
    if (机构占用筛选.value === 'unoccupied' && 设备.importedTenant) return false;
    if (!关键词) return true;
    return [
      设备.mac,
      设备.model,
      设备.name,
      设备.importedTenant?.fullName ?? '',
      设备.importedTenant?.shortName ?? '',
    ].join(' ').toLowerCase().includes(关键词);
  });
});

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

async function 读取设备列表() {
  设备列表.value = (await 获取设备目录()).items;
  导入后列表刷新失败.value = false;
}

async function 刷新导入后列表() {
  if (正在刷新导入后列表.value) return;
  正在刷新导入后列表.value = true;
  try {
    await 读取设备列表();
    加载错误.value = '';
  } catch {
    导入后列表刷新失败.value = true;
  } finally {
    正在刷新导入后列表.value = false;
  }
}

async function 加载设备() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    await 读取设备列表();
  } catch (错误) {
    加载错误.value = 错误文本(错误, '设备目录加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

function 请求删除设备(设备: Device) {
  if (!是超级管理员.value) return;
  操作错误.value = '';
  操作提示.value = '';
  待删除设备.value = 设备;
}

async function 确认删除设备() {
  const 设备 = 待删除设备.value;
  if (!设备 || !是超级管理员.value) return;
  正在删除编号.value = 设备.id;
  try {
    await 删除全局设备(设备.id);
    待删除设备.value = null;
    操作提示.value = `已删除设备 ${设备.mac}`;
    await 加载设备();
  } catch (错误) {
    待删除设备.value = null;
    操作错误.value = 错误文本(错误, '删除设备失败，请稍后重试');
  } finally {
    正在删除编号.value = null;
  }
}

function 重置设备筛选() {
  设备关键词.value = '';
  机构占用筛选.value = 'all';
}

function 筛选设备() {
  操作错误.value = '';
}

function 打开新增对话框() {
  编辑目标.value = null;
  表单.mac = '';
  表单.model = '';
  表单.name = '';
  表单错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
  表单对话框显示.value = true;
}

function 打开编辑对话框(设备: Device) {
  编辑目标.value = 设备;
  表单.mac = 设备.mac;
  表单.model = 设备.model;
  表单.name = 设备.name;
  表单错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
  表单对话框显示.value = true;
}

async function 提交表单() {
  表单错误.value = '';
  正在提交.value = true;
  try {
    if (编辑目标.value) {
      await 更新设备(编辑目标.value.id, {
        mac: 表单.mac,
        model: 表单.model,
        name: 表单.name,
      });
      操作提示.value = '设备信息已更新';
    } else {
      await 新增设备({
        mac: 表单.mac,
        model: 表单.model,
        name: 表单.name,
      });
      操作提示.value = '设备已新增到全局目录';
    }
    表单对话框显示.value = false;
    await 加载设备();
  } catch (错误) {
    表单错误.value = 错误文本(错误, '设备保存失败，请检查填写内容');
  } finally {
    正在提交.value = false;
  }
}

function 选择导入文件(事件: Event) {
  const 输入 = 事件.target as HTMLInputElement;
  选中文件.value = 输入.files?.[0] ?? null;
  导入错误.value = '';
}

async function 提交导入() {
  if (正在加载.value || 正在导入.value || 正在刷新导入后列表.value) return;
  导入错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
  if (!选中文件.value) {
    导入错误.value = '请选择要导入的 CSV 文件';
    return;
  }
  正在导入.value = true;
  try {
    const 结果 = await 导入设备清单(选中文件.value);
    导入结果.value = 结果;
    操作提示.value = `已导入 ${结果.importedCount} 台设备`;
    选中文件.value = null;
    if (文件输入.value) 文件输入.value.value = '';
    await 刷新导入后列表();
  } catch (错误) {
    导入错误.value = 错误文本(错误, '设备清单导入失败，请检查文件内容');
  } finally {
    正在导入.value = false;
  }
}

onMounted(加载设备);
</script>

<template>
  <section class="page-section device-asset-page">
    <header class="page-heading device-heading">
      <div>
        <p class="eyebrow">全局设备资产</p>
        <h1>设备目录</h1>
        <p class="helper-text">
          平台超级管理员与运营人员可维护全局设备。新设备不预先归属机构，由机构后续导入使用。
        </p>
      </div>
      <AdminButton class="button button-primary" type="button" @click="打开新增对话框">新增设备</AdminButton>
    </header>

    <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

    <section class="governance-summary device-asset-summary" aria-label="设备资产概览">
      <article class="governance-summary-card governance-summary-primary">
        <span>设备资产</span>
        <strong>设备总数 {{ 设备列表.length }}</strong>
        <small>全局设备目录</small>
      </article>
      <article class="governance-summary-card">
        <span>当前占用</span>
        <strong>已占用 {{ 已占用数 }}</strong>
        <small>已被机构导入使用</small>
      </article>
      <article class="governance-summary-card">
        <span>可分配</span>
        <strong>未占用 {{ 未占用数 }}</strong>
        <small>可供机构后续导入</small>
      </article>
    </section>

    <section class="panel device-import-panel" aria-label="设备清单批量导入">
      <div>
        <p class="eyebrow">批量导入</p>
        <h2 id="device-import-title">导入设备清单</h2>
        <p class="helper-text">
          上传 UTF-8 编码的 CSV 文件，表头支持“MAC、型号、名称”，设备名称可留空并自动生成。
        </p>
      </div>
      <div class="device-import-controls">
        <div class="device-import-file">
          <label for="device-import-file">导入设备清单</label>
          <input
            id="device-import-file"
            ref="文件输入"
            type="file"
            accept=".csv,text/csv"
            :disabled="正在导入 || 正在刷新导入后列表"
            @change="选择导入文件"
          />
        </div>
        <AdminButton class="button button-primary" type="button" :disabled="正在加载 || 正在导入 || 正在刷新导入后列表 || !选中文件" @click="提交导入">
          {{ 正在导入 ? '正在导入…' : '导入设备' }}
        </AdminButton>
      </div>
      <div v-if="导入错误" class="alert alert-error" role="alert">{{ 导入错误 }}</div>
      <section v-if="导入结果" class="device-import-result" aria-label="设备导入结果">
        <div class="alert alert-success" role="status">
          成功导入 {{ 导入结果.importedCount }} 台，忽略 0 行
        </div>
        <div v-if="导入后列表刷新失败" class="alert alert-warning device-import-refresh" role="alert">
          <span>设备已导入，列表刷新失败。无需再次上传文件。</span>
          <AdminButton class="button button-secondary" type="button" :disabled="正在导入 || 正在刷新导入后列表" @click="刷新导入后列表">
            {{ 正在刷新导入后列表 ? '正在刷新列表…' : '重试刷新列表' }}
          </AdminButton>
        </div>
        <p v-else-if="正在刷新导入后列表" class="helper-text" role="status">正在刷新设备列表…</p>
        <p v-else class="helper-text">最近导入的 {{ 导入结果.items.length }} 台设备已进入全局目录，可在下方继续筛选或编辑。</p>
      </section>
    </section>

    <section class="panel governance-panel device-directory-panel">
      <header class="governance-panel-heading">
        <div>
          <p class="eyebrow">全局目录</p>
          <h2>设备清单与占用机构</h2>
          <p class="helper-text">按 MAC、型号、设备名称或占用机构筛选；危险删除操作仅平台超级管理员可见并需二次确认。</p>
        </div>
        <span class="read-only-chip">{{ 是超级管理员 ? '可维护与删除' : '可维护不可删除' }}</span>
      </header>

      <div class="device-directory-filters" aria-label="设备筛选">
        <div class="patient-filter-field">
          <label for="device-keyword">设备关键词</label>
          <AdminInput id="device-keyword" v-model="设备关键词" type="search" placeholder="MAC、型号、名称或机构" />
        </div>
        <div class="patient-filter-field">
          <label for="device-occupancy">机构占用</label>
          <AdminSelect id="device-occupancy" v-model="机构占用筛选">
            <AdminOption value="all" label="全部设备" />
            <AdminOption value="occupied" label="已被机构占用" />
            <AdminOption value="unoccupied" label="未被机构占用" />
          </AdminSelect>
        </div>
        <div class="device-filter-actions">
          <AdminButton class="button button-primary" type="button" @click="筛选设备">筛选设备</AdminButton>
          <AdminButton class="button button-secondary" type="button" @click="重置设备筛选">重置筛选</AdminButton>
        </div>
      </div>

      <div v-if="正在加载" class="state-box">正在加载全局设备目录…</div>
      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <AdminButton class="button" type="button" @click="加载设备">重新加载</AdminButton>
      </div>
      <div v-else class="table-wrap device-governance-wrap">
        <table class="data-table device-table device-governance-table" aria-label="全局设备目录">
          <thead>
            <tr>
              <th scope="col">MAC</th>
              <th scope="col">型号</th>
              <th scope="col">名称</th>
              <th scope="col">当前占用机构</th>
              <th scope="col">更新时间</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="设备 in 筛选后设备" :key="设备.id">
              <td class="device-mono-cell"><span class="strong-cell">{{ 设备.mac }}</span></td>
              <td class="device-model-cell">{{ 设备.model }}</td>
              <td class="device-name-cell">{{ 设备.name }}</td>
              <td class="device-tenant-cell">
                <span v-if="设备.importedTenant" :title="设备.importedTenant.fullName">{{ 设备.importedTenant.fullName }}</span>
                <span v-else class="table-subtext">未被机构导入</span>
              </td>
              <td class="device-time-cell">{{ 设备.updatedAt.slice(0, 10) }}</td>
              <td>
                <span class="action-group device-row-actions">
                  <button class="text-button" type="button" @click="打开编辑对话框(设备)">编辑</button>
                  <button
                    v-if="是超级管理员"
                    class="text-button danger-text"
                    type="button"
                    :disabled="正在删除编号 === 设备.id"
                    @click="请求删除设备(设备)"
                  >
                    {{ 正在删除编号 === 设备.id ? '正在删除…' : '删除' }}
                  </button>
                </span>
              </td>
            </tr>
            <tr v-if="!筛选后设备.length">
              <td colspan="6" class="empty-cell">
                {{ 设备列表.length ? '暂无符合条件的设备' : '暂无设备，请先新增或批量导入' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <AdminOverlay v-if="表单对话框显示" :title="编辑目标 ? '编辑设备' : '新增设备'" :busy="正在提交" @close="表单对话框显示 = false">
      <section
        class="dialog-card"
      >
        <p class="eyebrow">全局设备</p>
        <h2 id="device-form-title">{{ 编辑目标 ? '编辑设备' : '新增设备' }}</h2>
        <form class="form-stack account-dialog-form" @submit.prevent="提交表单">
          <div class="field">
            <label for="device-mac">MAC</label>
            <AdminInput id="device-mac" v-model="表单.mac" type="text" maxlength="24" autocomplete="off" placeholder="请输入 12 位英文字母或数字" />
          </div>
          <div class="field">
            <label for="device-model">型号</label>
            <AdminInput id="device-model" v-model="表单.model" type="text" maxlength="32" autocomplete="off" placeholder="请输入 1～32 个字符" />
          </div>
          <div class="field">
            <label for="device-name">设备名称</label>
            <AdminInput id="device-name" v-model="表单.name" type="text" autocomplete="off" placeholder="留空时自动生成" />
          </div>
          <span v-if="表单错误" class="field-error" role="alert">{{ 表单错误 }}</span>
          <div class="dialog-actions">
            <AdminButton class="button" type="button" :disabled="正在提交" @click="表单对话框显示 = false">取消</AdminButton>
            <AdminButton class="button button-primary" type="submit" :disabled="正在提交">
              {{ 正在提交 ? '正在保存…' : 编辑目标 ? '保存修改' : '确认新增' }}
            </AdminButton>
          </div>
        </form>
      </section>
    </AdminOverlay>

    <AdminOverlay v-if="待删除设备" title="确认删除设备" :busy="正在删除编号 !== null" @close="待删除设备 = null">
      <section class="dialog-card">
        <p class="eyebrow">危险操作确认</p>
        <h2>确认删除设备</h2>
        <p>将删除全局设备 {{ 待删除设备.mac }}（{{ 待删除设备.name }}）。若设备已被机构占用，机构端对应记录也会同步移除；该操作不可撤销。</p>
        <div class="dialog-actions">
          <AdminButton class="button button-secondary" type="button" :disabled="正在删除编号 !== null" @click="待删除设备 = null">取消</AdminButton>
          <AdminButton class="button button-danger" type="button" :disabled="正在删除编号 !== null" @click="确认删除设备">
            {{ 正在删除编号 !== null ? '正在删除…' : '确认删除' }}
          </AdminButton>
        </div>
      </section>
    </AdminOverlay>
  </section>
</template>