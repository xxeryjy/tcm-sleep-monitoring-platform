<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, ref } from 'vue';
import {
  ApiError,
  更新机构异常规则,
  获取机构异常规则,
  获取机构列表,
} from '../api';
import type { AbnormalRule, Tenant } from '../types';

const 机构列表 = ref<Tenant[]>([]);
const 选中机构编号 = ref('');
const 规则列表 = ref<AbnormalRule[]>([]);
const 正在加载 = ref(true);
const 正在加载规则 = ref(false);
const 保存中编号 = ref<string[]>([]);
const 加载错误 = ref('');
const 规则加载错误 = ref('');
const 操作错误 = ref('');
const 操作提示 = ref('');
const 无权限 = ref(false);

const 总规则数 = computed(() => 规则列表.value.length);
const 已开启数 = computed(() => 规则列表.value.filter((规则) => 规则.enabled).length);
const 已关闭数 = computed(() => 总规则数.value - 已开启数.value);

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

function 正在保存(规则编号: string) {
  return 保存中编号.value.includes(规则编号);
}

async function 加载规则(机构编号: number) {
  正在加载规则.value = true;
  规则加载错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
  规则列表.value = [];
  try {
    const 结果 = await 获取机构异常规则(机构编号);
    规则列表.value = 结果.items;
  } catch (错误) {
    if (错误 instanceof ApiError && 错误.status === 403) {
      无权限.value = true;
      规则加载错误.value = '';
      return;
    }
    规则加载错误.value = 错误文本(错误, '规则列表加载失败，请稍后重试');
  } finally {
    正在加载规则.value = false;
  }
}

async function 加载页面() {
  正在加载.value = true;
  加载错误.value = '';
  无权限.value = false;
  try {
    const 结果 = await 获取机构列表();
    机构列表.value = 结果.items;
    if (!机构列表.value.length) {
      选中机构编号.value = '';
      规则列表.value = [];
      return;
    }
    选中机构编号.value = String(机构列表.value[0].id);
    await 加载规则(机构列表.value[0].id);
  } catch (错误) {
    if (错误 instanceof ApiError && 错误.status === 403) {
      无权限.value = true;
    } else {
      加载错误.value = 错误文本(错误, '异常规则页面加载失败，请稍后重试');
    }
  } finally {
    正在加载.value = false;
  }
}

async function 切换机构() {
  if (!选中机构编号.value) {
    规则列表.value = [];
    return;
  }
  await 加载规则(Number(选中机构编号.value));
}

async function 重新加载规则() {
  if (!选中机构编号.value) return;
  await 加载规则(Number(选中机构编号.value));
}

async function 切换规则(规则: AbnormalRule) {
  if (!选中机构编号.value || 正在保存(规则.code)) return;
  const 原状态 = 规则.enabled;
  const 目标状态 = !原状态;
  规则.enabled = 目标状态;
  保存中编号.value = [...保存中编号.value, 规则.code];
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 结果 = await 更新机构异常规则(
      Number(选中机构编号.value),
      规则.code,
      目标状态,
    );
    const 索引 = 规则列表.value.findIndex((项) => 项.code === 规则.code);
    if (索引 >= 0) 规则列表.value[索引] = 结果.item;
    操作提示.value = `${规则.code} 规则已${结果.item.enabled ? '开启' : '关闭'}`;
  } catch (错误) {
    规则.enabled = 原状态;
    操作错误.value = `规则保存失败，已恢复原状态：${错误文本(错误, '请稍后重试')}`;
  } finally {
    保存中编号.value = 保存中编号.value.filter((编号) => 编号 !== 规则.code);
  }
}

onMounted(加载页面);
</script>

<template>
  <section class="page-section abnormal-rule-governance-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台规则治理</p>
        <h1>异常规则</h1>
        <p class="helper-text">
          仅平台超级管理员可查看固定规则目录，并按机构独立控制后续采集开关。关闭规则只停止后续生成，不删除历史事件、阅读状态或备注。
        </p>
      </div>
    </header>

    <div v-if="正在加载" class="panel state-box">正在加载异常规则…</div>
    <div v-else-if="无权限" class="panel state-box">
      <div class="alert alert-error" role="alert">没有访问异常规则的权限</div>
    </div>
    <div v-else-if="加载错误" class="panel state-box">
      <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
      <AdminButton class="button" type="button" @click="加载页面">重新加载</AdminButton>
    </div>

    <template v-else>
      <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
      <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

      <section class="governance-summary abnormal-rule-overview" aria-label="异常规则治理概览">
        <div class="governance-summary-card governance-summary-primary">
          <span>固定规则目录</span>
          <strong>规则总数 {{ 总规则数 }}</strong>
          <small>固定目录 H01～H14</small>
        </div>
        <div class="governance-summary-card">
          <span>当前机构开启</span>
          <strong>已开启 {{ 已开启数 }}</strong>
          <small>按机构独立保存</small>
        </div>
        <div class="governance-summary-card">
          <span>当前机构关闭</span>
          <strong>已关闭 {{ 已关闭数 }}</strong>
          <small>关闭不删除历史事件、阅读状态或备注</small>
        </div>
      </section>

      <section class="panel abnormal-rule-panel governance-panel">
        <header class="abnormal-rule-toolbar">
          <div>
            <p class="eyebrow">租户隔离配置</p>
            <h2>机构规则开关</h2>
            <p class="helper-text">未配置的规则默认开启；每个机构单独保存，互不影响。</p>
          </div>
          <div class="patient-filter-field abnormal-rule-tenant-field">
            <label for="abnormal-rule-tenant">选择机构</label>
            <AdminSelect
              id="abnormal-rule-tenant"
              v-model="选中机构编号"
              :disabled="正在加载规则"
              @change="切换机构"
            >
              <AdminOption v-if="!机构列表.length" value="" label="暂无机构" />
              <AdminOption v-for="机构 in 机构列表" :key="机构.id" :value="String(机构.id)" :label="机构.fullName" />
            </AdminSelect>
          </div>
        </header>

        <div v-if="!机构列表.length" class="state-box">暂无机构，请先创建机构后再配置异常规则</div>
        <div v-else-if="正在加载规则" class="state-box">正在加载该机构异常规则…</div>
        <div v-else-if="规则加载错误" class="state-box">
          <div class="alert alert-error" role="alert">{{ 规则加载错误 }}</div>
          <AdminButton class="button" type="button" @click="重新加载规则">重新加载规则</AdminButton>
        </div>

        <template v-else>

          <div class="abnormal-rule-list">
            <article
              v-for="规则 in 规则列表"
              :key="规则.code"
              class="abnormal-rule-card"
              :aria-label="`${规则.code} ${规则.name}`"
            >
              <header class="abnormal-rule-card-heading">
                <div>
                  <p class="eyebrow">{{ 规则.code }} · 事件编码 {{ 规则.eventCode }}</p>
                  <h2>{{ 规则.name }}</h2>
                </div>
                <div class="abnormal-rule-switch-area">
                  <span
                    class="status-badge"
                    :class="规则.enabled ? 'status-enabled' : 'status-disabled'"
                  >
                    {{ 规则.enabled ? '已开启' : '已关闭' }}
                  </span>
                  <button
                    class="abnormal-rule-switch"
                    type="button"
                    role="switch"
                    :aria-checked="规则.enabled ? 'true' : 'false'"
                    :aria-label="`${规则.code} 规则开关`"
                    :disabled="正在保存(规则.code)"
                    @click="切换规则(规则)"
                  >
                    <span aria-hidden="true"></span>
                  </button>
                  <span v-if="正在保存(规则.code)" class="rule-saving-text">保存中…</span>
                </div>
              </header>

              <dl class="abnormal-rule-details">
                <div>
                  <dt>逻辑摘要</dt>
                  <dd>{{ 规则.logicSummary }}</dd>
                </div>
                <div>
                  <dt>监测指标</dt>
                  <dd>{{ 规则.metrics.join('、') }}</dd>
                </div>
                <div>
                  <dt>数据前提</dt>
                  <dd>{{ 规则.dataPrerequisites }}</dd>
                </div>
                <div>
                  <dt>触发条件</dt>
                  <dd>{{ 规则.triggerCondition }}</dd>
                </div>
                <div>
                  <dt>注意事项</dt>
                  <dd>{{ 规则.cautions }}</dd>
                </div>
              </dl>
            </article>
          </div>
        </template>
      </section>
    </template>
  </section>
</template>
