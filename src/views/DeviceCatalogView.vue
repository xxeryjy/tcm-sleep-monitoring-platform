<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ApiError, 新增设备, 更新设备, 导入设备清单, 获取设备目录, 删除全局设备 } from '../api';
import { 当前用户 } from '../auth';
import type { Device } from '../types';

const 设备列表 = ref<Device[]>([]);
const 是超级管理员 = computed(() => 当前用户.value?.role === 'super_admin');
const 正在加载 = ref(true);
const 正在删除编号 = ref<number | null>(null);
const 正在提交 = ref(false);
const 正在导入 = ref(false);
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

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

async function 加载设备() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    设备列表.value = (await 获取设备目录()).items;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '设备目录加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

async function 删除单个设备(设备: Device) {
  操作错误.value = '';
  操作提示.value = '';
  正在删除编号.value = 设备.id;
  try {
    await 删除全局设备(设备.id);
    操作提示.value = `已删除设备 ${设备.mac}`;
    await 加载设备();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '删除设备失败，请稍后重试');
  } finally {
    正在删除编号.value = null;
  }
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
    操作提示.value = `已导入 ${结果.importedCount} 台设备`;
    选中文件.value = null;
    if (文件输入.value) 文件输入.value.value = '';
    await 加载设备();
  } catch (错误) {
    导入错误.value = 错误文本(错误, '设备清单导入失败，请检查文件内容');
  } finally {
    正在导入.value = false;
  }
}

onMounted(加载设备);
</script>

<template>
  <section class="page-section">
    <header class="page-heading device-heading">
      <div>
        <p class="eyebrow">全局设备资产</p>
        <h1>设备目录</h1>
        <p class="helper-text">
          平台超级管理员与运营人员可维护全局设备。新设备不预先归属机构，由机构后续导入使用。
        </p>
      </div>
      <button class="button button-primary" type="button" @click="打开新增对话框">新增设备</button>
    </header>

    <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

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
            @change="选择导入文件"
          />
        </div>
        <button class="button" type="button" :disabled="正在导入 || !选中文件" @click="提交导入">
          {{ 正在导入 ? '正在导入…' : '导入设备' }}
        </button>
      </div>
      <div v-if="导入错误" class="alert alert-error" role="alert">{{ 导入错误 }}</div>
    </section>

    <section class="panel account-table-panel">
      <div v-if="正在加载" class="state-box">正在加载全局设备目录…</div>
      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <button class="button" type="button" @click="加载设备">重新加载</button>
      </div>
      <div v-else class="table-wrap">
        <table class="data-table device-table" aria-label="全局设备目录">
          <thead>
            <tr>
              <th scope="col">MAC</th>
              <th scope="col">型号</th>
              <th scope="col">名称</th>
              <th scope="col">导入机构</th>
              <th scope="col">更新时间</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="设备 in 设备列表" :key="设备.id">
              <td><span class="strong-cell">{{ 设备.mac }}</span></td>
              <td>{{ 设备.model }}</td>
              <td>{{ 设备.name }}</td>
              <td>
                <span v-if="设备.importedTenant">{{ 设备.importedTenant.fullName }}</span>
                <span v-else class="table-subtext">未被机构导入</span>
              </td>
              <td>{{ 设备.updatedAt.slice(0, 10) }}</td>
              <td>
                <span class="action-group">
                  <button class="text-button" type="button" @click="打开编辑对话框(设备)">编辑</button>
                  <button
                    v-if="是超级管理员"
                    class="text-button"
                    type="button"
                    :disabled="正在删除编号 === 设备.id"
                    @click="删除单个设备(设备)"
                  >
                    {{ 正在删除编号 === 设备.id ? '正在删除…' : '删除' }}
                  </button>
                </span>
              </td>
            </tr>
            <tr v-if="!设备列表.length">
              <td colspan="6" class="empty-cell">暂无设备，请先新增或批量导入</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div v-if="表单对话框显示" class="dialog-backdrop" @click.self="表单对话框显示 = false">
      <section
        class="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="device-form-title"
      >
        <p class="eyebrow">全局设备</p>
        <h2 id="device-form-title">{{ 编辑目标 ? '编辑设备' : '新增设备' }}</h2>
        <form class="form-stack account-dialog-form" @submit.prevent="提交表单">
          <div class="field">
            <label for="device-mac">MAC</label>
            <input
              id="device-mac"
              v-model="表单.mac"
              type="text"
              maxlength="24"
              autocomplete="off"
              placeholder="请输入 12 位英文字母或数字"
            />
          </div>
          <div class="field">
            <label for="device-model">型号</label>
            <input
              id="device-model"
              v-model="表单.model"
              type="text"
              maxlength="32"
              autocomplete="off"
              placeholder="请输入 1～32 个字符"
            />
          </div>
          <div class="field">
            <label for="device-name">设备名称</label>
            <input
              id="device-name"
              v-model="表单.name"
              type="text"
              autocomplete="off"
              placeholder="留空时自动生成"
            />
          </div>
          <span v-if="表单错误" class="field-error" role="alert">{{ 表单错误 }}</span>
          <div class="dialog-actions">
            <button class="button" type="button" :disabled="正在提交" @click="表单对话框显示 = false">取消</button>
            <button class="button button-primary" type="submit" :disabled="正在提交">
              {{ 正在提交 ? '正在保存…' : 编辑目标 ? '保存修改' : '确认新增' }}
            </button>
          </div>
        </form>
      </section>
    </div>
  </section>
</template>
