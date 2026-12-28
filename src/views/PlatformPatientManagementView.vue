<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ApiError, 删除平台患者, 获取平台患者列表, 获取机构列表 } from '../api';
import type { ExternalOnlineStatus, Tenant, TenantPatient } from '../types';

const 机构列表 = ref<Tenant[]>([]);
const 选中机构编号 = ref('');
const 患者列表 = ref<TenantPatient[]>([]);
const 正在加载机构 = ref(true);
const 正在加载患者 = ref(false);
const 正在删除编号 = ref<number | null>(null);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作提示 = ref('');
const 选中机构 = computed(
  () => 机构列表.value.find((机构) => String(机构.id) === 选中机构编号.value) ?? null,
);

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

function 在线状态文本(状态: ExternalOnlineStatus) {
  if (状态 === 'online') return '在线';
  if (状态 === 'offline') return '离线';
  return '未知';
}

function 在线状态样式(状态: ExternalOnlineStatus) {
  if (状态 === 'online') return 'status-enabled';
  if (状态 === 'offline') return 'status-disabled';
  return 'status-unknown';
}

async function 加载机构() {
  正在加载机构.value = true;
  加载错误.value = '';
  try {
    机构列表.value = (await 获取机构列表()).items;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '机构列表加载失败，请稍后重试');
  } finally {
    正在加载机构.value = false;
  }
}

async function 加载患者() {
  操作错误.value = '';
  患者列表.value = [];
  if (!选中机构编号.value) return;
  正在加载患者.value = true;
  try {
    患者列表.value = (
      await 获取平台患者列表(Number(选中机构编号.value), { page: 1, pageSize: 100 })
    ).items;
  } catch (错误) {
    操作错误.value = 错误文本(错误, '机构患者档案加载失败，请稍后重试');
  } finally {
    正在加载患者.value = false;
  }
}

async function 切换机构并加载() {
  操作提示.value = '';
  await 加载患者();
}

async function 删除患者(患者: TenantPatient) {
  if (!选中机构.value) return;
  正在删除编号.value = 患者.id;
  操作错误.value = '';
  操作提示.value = '';
  try {
    await 删除平台患者(患者.id);
    操作提示.value = `已删除患者 ${患者.id}，历史记录已保留`;
    await 加载患者();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '患者档案删除失败，请稍后重试');
  } finally {
    正在删除编号.value = null;
  }
}

onMounted(加载机构);
</script>

<template>
  <section class="page-section">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台患者档案治理</p>
        <h1>患者管理</h1>
        <p class="helper-text">
          平台超级管理员与平台运营人员可按机构查看并删除患者档案。删除只移除患者主档，异常、阅读、备注和审计记录继续保留。
        </p>
      </div>
    </header>

    <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

    <section class="panel platform-patient-panel">
      <div v-if="正在加载机构" class="state-box">正在加载机构列表…</div>
      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <button class="button" type="button" @click="加载机构">重新加载</button>
      </div>
      <template v-else>
        <div class="platform-patient-toolbar">
          <div class="patient-filter-field">
            <label for="platform-patient-tenant">按机构查看</label>
            <select
              id="platform-patient-tenant"
              v-model="选中机构编号"
              @change="切换机构并加载"
            >
              <option value="">请选择机构</option>
              <option v-for="机构 in 机构列表" :key="机构.id" :value="String(机构.id)">
                {{ 机构.fullName }}
              </option>
            </select>
          </div>
          <span v-if="选中机构" class="platform-patient-scope">
            当前机构：{{ 选中机构.fullName }}
          </span>
        </div>

        <div class="table-wrap">
          <div v-if="正在加载患者" class="state-box">正在加载患者档案…</div>
          <table v-else class="data-table platform-patient-table" aria-label="平台患者列表">
            <thead>
              <tr>
                <th scope="col">机构</th>
                <th scope="col">姓名</th>
                <th scope="col">手机号</th>
                <th scope="col">备注</th>
                <th scope="col">设备关联</th>
                <th scope="col">设备 MAC</th>
                <th scope="col">连接状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="患者 in 患者列表" :key="患者.id">
                <td>{{ 选中机构?.fullName || '—' }}</td>
                <td><span class="strong-cell">{{ 患者.name || '未填写姓名' }}</span></td>
                <td>{{ 患者.mobile || '—' }}</td>
                <td>{{ 患者.remark || '—' }}</td>
                <td>{{ 患者.deviceLinked ? '已关联' : '未关联' }}</td>
                <td>{{ 患者.deviceMac || '—' }}</td>
                <td>
                  <span class="status-badge" :class="在线状态样式(患者.onlineStatus)">
                    {{ 在线状态文本(患者.onlineStatus) }}
                  </span>
                </td>
                <td>
                  <button
                    class="text-button danger-text"
                    type="button"
                    :disabled="正在删除编号 === 患者.id"
                    @click="删除患者(患者)"
                  >
                    {{ 正在删除编号 === 患者.id ? '正在删除…' : '删除' }}
                  </button>
                </td>
              </tr>
              <tr v-if="!选中机构编号">
                <td colspan="8" class="empty-cell">请选择机构查看患者档案</td>
              </tr>
              <tr v-else-if="!患者列表.length">
                <td colspan="8" class="empty-cell">暂无患者档案</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>
  </section>
</template>
