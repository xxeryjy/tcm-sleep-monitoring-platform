import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const 会话有效期毫秒 = 7 * 24 * 60 * 60 * 1000;
const 已初始化异常事件数据库 = new WeakSet();

function 补充缺失字段(数据库, 表名, 字段定义列表) {
  const 现有字段 = new Set(
    数据库.prepare(`PRAGMA table_info(${表名})`).all().map((字段) => 字段.name),
  );
  for (const [字段名, 字段定义] of 字段定义列表) {
    if (!现有字段.has(字段名)) {
      数据库.exec(`ALTER TABLE ${表名} ADD COLUMN ${字段名} ${字段定义}`);
    }
  }
}

function 确保异常事件表(数据库) {
  if (已初始化异常事件数据库.has(数据库)) return;
  数据库.exec(`
    CREATE TABLE IF NOT EXISTS abnormal_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      patient_id INTEGER,
      tenant_device_id INTEGER,
      device_id INTEGER,
      device_mac TEXT NOT NULL,
      rule_code TEXT NOT NULL,
      event_code TEXT NOT NULL,
      rule_name TEXT NOT NULL,
      hit_status TEXT NOT NULL CHECK (hit_status IN ('HIT')),
      eval_date TEXT NOT NULL,
      source_report_id INTEGER,
      occur_time TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
      idempotency_key TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
      UNIQUE (tenant_id, idempotency_key),
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
      FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_abnormal_events_tenant_time
      ON abnormal_events(tenant_id, is_read, occur_time DESC);
    CREATE INDEX IF NOT EXISTS idx_abnormal_events_patient
      ON abnormal_events(patient_id);
    CREATE INDEX IF NOT EXISTS idx_abnormal_events_device
      ON abnormal_events(tenant_device_id);

    CREATE TABLE IF NOT EXISTS reading_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      patient_id INTEGER,
      tenant_device_id INTEGER,
      metric TEXT NOT NULL DEFAULT '',
      event_id INTEGER,
      reader_user_id INTEGER,
      reader_account TEXT,
      reader_name TEXT,
      read_at TEXT,
      created_at TEXT,
      updated_at TEXT,
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
      FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
    );
  `);
  补充缺失字段(数据库, 'reading_records', [
    ['event_id', 'INTEGER'],
    ['reader_user_id', 'INTEGER'],
    ['reader_account', 'TEXT'],
    ['reader_name', 'TEXT'],
    ['read_at', 'TEXT'],
    ['created_at', 'TEXT'],
    ['updated_at', 'TEXT'],
  ]);
  补充缺失字段(数据库, 'patient_remarks', [
    ['event_id', 'INTEGER'],
    ['author_user_id', 'INTEGER'],
    ['author_account', 'TEXT'],
    ['author_role', 'TEXT'],
  ]);
  数据库.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_reading_records_event_id
      ON reading_records(event_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_patient_remarks_event_id
      ON patient_remarks(event_id);
  `);
  已初始化异常事件数据库.add(数据库);
}
const 异常事件查询字段 = `
  e.id, e.tenant_id, e.patient_id, e.tenant_device_id, e.device_id,
  e.device_mac, e.rule_code, e.event_code, e.rule_name, e.hit_status,
  e.eval_date, e.source_report_id, e.occur_time, e.is_read, e.idempotency_key,
  e.evidence_json, e.detail, e.created_at, e.updated_at,
  p.name AS patient_name, p.mobile AS patient_mobile, p.bound_at AS patient_bound_at,
  d.name AS device_name,
  r.reader_user_id, r.reader_account, r.reader_name, r.read_at,
  pr.content AS remark, pr.author_account AS remark_author_account,
  pr.updated_at AS remark_updated_at
`;

const 异常事件关联查询 = `
  FROM abnormal_events e
  LEFT JOIN patients p ON p.id = e.patient_id AND p.tenant_id = e.tenant_id
  LEFT JOIN tenant_devices td ON td.id = e.tenant_device_id AND td.tenant_id = e.tenant_id
  LEFT JOIN devices d ON d.id = COALESCE(td.device_id, e.device_id)
  LEFT JOIN reading_records r ON r.event_id = e.id AND r.tenant_id = e.tenant_id
  LEFT JOIN patient_remarks pr ON pr.event_id = e.id AND pr.tenant_id = e.tenant_id
`;

function 查询机构异常事件列表(数据库, 机构编号) {
  确保异常事件表(数据库);
  return 数据库
    .prepare(`
      SELECT ${异常事件查询字段}
      ${异常事件关联查询}
      WHERE e.tenant_id = ? AND e.deleted = 0
      ORDER BY e.occur_time DESC, e.id DESC
    `)
    .all(机构编号);
}

function 查询机构异常事件单条(数据库, 机构编号, 事件编号) {
  确保异常事件表(数据库);
  return (
    数据库
      .prepare(`
        SELECT ${异常事件查询字段}
        ${异常事件关联查询}
        WHERE e.tenant_id = ? AND e.id = ? AND e.deleted = 0
      `)
      .get(机构编号, 事件编号) ?? null
  );
}

function 执行标记机构异常事件已读(数据库, 机构编号, 事件编号列表, 阅读人) {
  确保异常事件表(数据库);
  const 编号列表 = [...new Set(
    (Array.isArray(事件编号列表) ? 事件编号列表 : [])
      .map(Number)
      .filter((编号) => Number.isInteger(编号) && 编号 > 0),
  )];
  if (!编号列表.length) return { markedCount: 0, processedIds: [] };
  数据库.exec('BEGIN IMMEDIATE');
  try {
    const 查询事件 = 数据库.prepare(`
      SELECT id, patient_id, tenant_device_id, rule_code
      FROM abnormal_events
      WHERE id = ? AND tenant_id = ? AND deleted = 0
    `);
    const 新增阅读记录 = 数据库.prepare(`
      INSERT OR IGNORE INTO reading_records (
        tenant_id, patient_id, tenant_device_id, metric, event_id,
        reader_user_id, reader_account, reader_name, read_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const 更新已读 = 数据库.prepare(`
      UPDATE abnormal_events
      SET is_read = 1, updated_at = ?
      WHERE id = ? AND tenant_id = ? AND deleted = 0
    `);
    let markedCount = 0;
    const processedIds = [];
    for (const 事件编号 of 编号列表) {
      const 事件 = 查询事件.get(事件编号, 机构编号);
      if (!事件) continue;
      const 时间 = new Date().toISOString();
      const 阅读时间 = 阅读人.readAt || 时间;
      const 插入结果 = 新增阅读记录.run(
        机构编号,
        事件.patient_id,
        事件.tenant_device_id,
        事件.rule_code,
        事件.id,
        阅读人.id ?? null,
        阅读人.account ?? null,
        阅读人.name ?? 阅读人.account ?? null,
        阅读时间,
        时间,
        时间,
      );
      if (Number(插入结果.changes) > 0) markedCount += 1;
      更新已读.run(时间, 事件编号, 机构编号);
      processedIds.push(事件编号);
    }
    数据库.exec('COMMIT');
    return { markedCount, processedIds };
  } catch (错误) {
    数据库.exec('ROLLBACK');
    throw 错误;
  }
}

function 执行全部标记机构异常事件已读(数据库, 机构编号, 阅读人) {
  确保异常事件表(数据库);
  const 未读编号 = 数据库
    .prepare(`
      SELECT id FROM abnormal_events
      WHERE tenant_id = ? AND deleted = 0 AND is_read = 0
      ORDER BY id ASC
    `)
    .all(机构编号)
    .map((记录) => Number(记录.id));
  if (!未读编号.length) return { markedCount: 0, processedIds: [] };
  return 执行标记机构异常事件已读(数据库, 机构编号, 未读编号, 阅读人);
}

function 执行更新机构异常事件备注(数据库, 机构编号, 事件编号, 备注, 作者) {
  确保异常事件表(数据库);
  const 事件 = 查询机构异常事件单条(数据库, 机构编号, 事件编号);
  if (!事件) return null;
  数据库.exec('BEGIN IMMEDIATE');
  try {
    const 时间 = new Date().toISOString();
    const 更新结果 = 数据库
      .prepare(`
        UPDATE patient_remarks
        SET content = ?, patient_id = ?, author_user_id = ?, author_account = ?,
            author_role = ?, updated_at = ?
        WHERE event_id = ? AND tenant_id = ?
      `)
      .run(
        备注,
        事件.patient_id ?? null,
        作者.id ?? null,
        作者.account ?? null,
        作者.role ?? null,
        时间,
        事件编号,
        机构编号,
      );
    if (Number(更新结果.changes) === 0) {
      数据库
        .prepare(`
          INSERT INTO patient_remarks (
            tenant_id, patient_id, content, event_id,
            author_user_id, author_account, author_role, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          机构编号,
          事件.patient_id ?? null,
          备注,
          事件编号,
          作者.id ?? null,
          作者.account ?? null,
          作者.role ?? null,
          时间,
          时间,
        );
    }
    数据库.exec('COMMIT');
  } catch (错误) {
    数据库.exec('ROLLBACK');
    throw 错误;
  }
  return 查询机构异常事件单条(数据库, 机构编号, 事件编号);
}

const 默认平台标签模板 = [
  { name: '健康', color: 'green', sortOrder: 1, enabled: true },
  { name: '失眠', color: 'red', sortOrder: 2, enabled: true },
  { name: '夜间易醒', color: 'red', sortOrder: 3, enabled: true },
  { name: '呼吸异常', color: 'red', sortOrder: 4, enabled: true },
  { name: '随访中', color: 'red', sortOrder: 5, enabled: true },
];

function 当前时间() {
  return new Date().toISOString();
}

function 生成密码摘要(密码) {
  const 盐 = randomBytes(16);
  const 摘要 = scryptSync(密码, 盐, 64);
  return `scrypt$${盐.toString('hex')}$${摘要.toString('hex')}`;
}

export function 校验密码(密码, 已保存摘要) {
  const [算法, 盐十六进制, 摘要十六进制] = String(已保存摘要).split('$');
  if (算法 !== 'scrypt' || !盐十六进制 || !摘要十六进制) return false;
  const 期望值 = Buffer.from(摘要十六进制, 'hex');
  const 实际值 = scryptSync(密码, Buffer.from(盐十六进制, 'hex'), 期望值.length);
  return 期望值.length === 实际值.length && timingSafeEqual(期望值, 实际值);
}

export function 计算会话摘要(令牌) {
  return createHash('sha256').update(令牌).digest('hex');
}

export function 创建数据存储(数据目录) {
  mkdirSync(数据目录, { recursive: true });
  const Logo目录 = path.join(数据目录, 'uploads', 'logos');
  mkdirSync(Logo目录, { recursive: true });

  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  数据库.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS platform_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      mobile TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'enabled',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES platform_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tenants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL UNIQUE,
      short_name TEXT NOT NULL,
      logo_file TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      contact_mobile TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('enabled', 'disabled')),
      remark TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mac TEXT NOT NULL UNIQUE COLLATE NOCASE,
      model TEXT NOT NULL,
      name TEXT NOT NULL,
      tenant_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      device_id INTEGER NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
      FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      tenant_device_id INTEGER,
      device_mac TEXT COLLATE NOCASE,
      name TEXT NOT NULL DEFAULT '',
      mobile TEXT,
      remark TEXT NOT NULL DEFAULT '',
      is_placeholder INTEGER NOT NULL DEFAULT 1 CHECK (is_placeholder IN (0, 1)),
      bound_at TEXT,
      recent_score REAL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
      FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS patient_remarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      patient_id INTEGER,
      content TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS platform_preset_tag_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      color TEXT NOT NULL CHECK (color IN ('green', 'red')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_preset_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      color TEXT NOT NULL CHECK (color IN ('green', 'red')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (tenant_id, name),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patient_preset_tags (
      patient_id INTEGER NOT NULL,
      preset_tag_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (patient_id, preset_tag_id),
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (preset_tag_id) REFERENCES tenant_preset_tags(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS patient_custom_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (patient_id, name),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tenant_abnormal_rule_configs (
      tenant_id INTEGER NOT NULL,
      rule_code TEXT NOT NULL,
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, rule_code),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tenant_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      mobile TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('tenant_admin', 'tenant_viewer')),
      status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled')),
      platform_disabled INTEGER NOT NULL DEFAULT 0 CHECK (platform_disabled IN (0, 1)),
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tenant_sessions (
      token_hash TEXT PRIMARY KEY,
      tenant_user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_user_id) REFERENCES tenant_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      actor_account TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id INTEGER,
      target_account TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tenant_users_tenant_id ON tenant_users(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_sessions_user_id ON tenant_sessions(tenant_user_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_devices_tenant_id ON tenant_devices(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_patients_tenant_id ON patients(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_patients_tenant_device_id ON patients(tenant_device_id);
    CREATE INDEX IF NOT EXISTS idx_patient_remarks_patient_id ON patient_remarks(patient_id);
    CREATE INDEX IF NOT EXISTS idx_patient_remarks_tenant_id ON patient_remarks(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_preset_tags_tenant_id ON tenant_preset_tags(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_patient_preset_tags_preset_tag_id ON patient_preset_tags(preset_tag_id);
    CREATE INDEX IF NOT EXISTS idx_patient_custom_tags_patient_id ON patient_custom_tags(patient_id);
    CREATE INDEX IF NOT EXISTS idx_patient_custom_tags_tenant_id ON patient_custom_tags(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_tenant_abnormal_rule_configs_tenant_id ON tenant_abnormal_rule_configs(tenant_id);
  `);

  // 兼容 Ticket 01 已创建的数据库，只补充本 Ticket 所需字段。
  const 平台账号字段 = new Set(
    数据库.prepare('PRAGMA table_info(platform_users)').all().map((字段) => 字段.name),
  );
  if (!平台账号字段.has('mobile')) {
    数据库.exec('ALTER TABLE platform_users ADD COLUMN mobile TEXT');
  }
  if (!平台账号字段.has('must_change_password')) {
    数据库.exec(
      'ALTER TABLE platform_users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!平台账号字段.has('updated_at')) {
    数据库.exec('ALTER TABLE platform_users ADD COLUMN updated_at TEXT');
  }
  数据库.exec(`
    UPDATE platform_users
    SET updated_at = created_at
    WHERE updated_at IS NULL OR updated_at = '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_users_mobile ON platform_users(mobile);
  `);

  const 机构账号字段 = new Set(
    数据库.prepare('PRAGMA table_info(tenant_users)').all().map((字段) => 字段.name),
  );
  if (!机构账号字段.has('must_change_password')) {
    数据库.exec(
      'ALTER TABLE tenant_users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!机构账号字段.has('name')) {
    数据库.exec("ALTER TABLE tenant_users ADD COLUMN name TEXT NOT NULL DEFAULT ''");
  }
  if (!机构账号字段.has('platform_disabled')) {
    数据库.exec(
      'ALTER TABLE tenant_users ADD COLUMN platform_disabled INTEGER NOT NULL DEFAULT 0',
    );
  }

  const 机构标签字段 = new Set(
    数据库.prepare('PRAGMA table_info(tenant_preset_tags)').all().map((字段) => 字段.name),
  );
  if (!机构标签字段.has('used_at')) {
    数据库.exec('ALTER TABLE tenant_preset_tags ADD COLUMN used_at TEXT');
  }

  const 默认模板数 = Number(
    数据库.prepare('SELECT COUNT(*) AS count FROM platform_preset_tag_templates').get().count,
  );
  if (默认模板数 === 0) {
    const 新增默认模板 = 数据库.prepare(`
      INSERT INTO platform_preset_tag_templates (
        name, color, sort_order, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    const 初始化时间 = 当前时间();
    for (const 标签 of 默认平台标签模板) {
      新增默认模板.run(
        标签.name,
        标签.color,
        标签.sortOrder,
        标签.enabled ? 1 : 0,
        初始化时间,
        初始化时间,
      );
    }
  }

  const 患者字段 = new Set(
    数据库.prepare('PRAGMA table_info(patients)').all().map((字段) => 字段.name),
  );
  if (!患者字段.has('bound_at')) {
    数据库.exec('ALTER TABLE patients ADD COLUMN bound_at TEXT');
  }
  if (!患者字段.has('recent_score')) {
    数据库.exec('ALTER TABLE patients ADD COLUMN recent_score REAL');
  }
  数据库.exec(`
    UPDATE patients
    SET bound_at = updated_at
    WHERE bound_at IS NULL AND mobile IS NOT NULL;

    INSERT INTO patient_remarks (tenant_id, patient_id, content, created_at, updated_at)
    SELECT p.tenant_id, p.id, p.remark, p.updated_at, p.updated_at
    FROM patients p
    WHERE TRIM(p.remark) <> ''
      AND NOT EXISTS (
        SELECT 1 FROM patient_remarks r
        WHERE r.patient_id = p.id AND r.content = p.remark
      );
  `);

  const 查询用户语句 = 数据库.prepare(`
    SELECT id, username, mobile, password_hash, role, status, must_change_password
    FROM platform_users
    WHERE username = ? OR mobile = ?
  `);
  const 查询平台账号语句 = 数据库.prepare(`
    SELECT id, username, mobile, role, status, must_change_password, created_at, updated_at
    FROM platform_users
    WHERE id = ?
  `);
  const 查询平台账号密码语句 = 数据库.prepare(`
    SELECT id, username, mobile, password_hash, role, status, must_change_password
    FROM platform_users
    WHERE id = ?
  `);
  const 平台账号列表语句 = 数据库.prepare(`
    SELECT id, username, mobile, role, status, must_change_password, created_at, updated_at
    FROM platform_users
    ORDER BY id ASC
  `);
  const 按手机号查询平台账号语句 = 数据库.prepare(`
    SELECT id, username, mobile, role, status
    FROM platform_users
    WHERE mobile = ?
  `);
  const 写入初始管理员语句 = 数据库.prepare(`
    INSERT INTO platform_users (
      username, mobile, password_hash, role, status, must_change_password, created_at, updated_at
    ) VALUES (?, NULL, ?, 'super_admin', 'enabled', 0, ?, ?)
  `);
  const 新增平台账号语句 = 数据库.prepare(`
    INSERT INTO platform_users (
      username, mobile, password_hash, role, status, must_change_password, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const 更新平台账号语句 = 数据库.prepare(`
    UPDATE platform_users
    SET username = ?, mobile = ?, role = ?, status = ?, updated_at = ?
    WHERE id = ?
  `);
  const 更新密码语句 = 数据库.prepare(`
    UPDATE platform_users
    SET password_hash = ?, must_change_password = 0, updated_at = ?
    WHERE id = ?
  `);

  // 固定超级管理员账号仅在首次启动时写入，后续重启保持原记录。
  if (!查询用户语句.get('admin', 'admin')) {
    const 时间 = 当前时间();
    写入初始管理员语句.run('admin', 生成密码摘要('admin123'), 时间, 时间);
  }

  const 写入会话语句 = 数据库.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  );
  const 查询会话语句 = 数据库.prepare(`
    SELECT
      s.expires_at,
      u.id,
      u.username,
      u.mobile,
      u.role,
      u.status,
      u.must_change_password
    FROM sessions s
    JOIN platform_users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `);
  const 删除会话语句 = 数据库.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const 删除用户会话语句 = 数据库.prepare('DELETE FROM sessions WHERE user_id = ?');

  const 列表机构语句 = 数据库.prepare('SELECT * FROM tenants ORDER BY id DESC');
  const 机构详情语句 = 数据库.prepare('SELECT * FROM tenants WHERE id = ?');
  const 按全称查机构语句 = 数据库.prepare('SELECT * FROM tenants WHERE full_name = ?');
  const 更新机构状态语句 = 数据库.prepare(
    'UPDATE tenants SET status = ?, updated_at = ? WHERE id = ?',
  );
  const 新增机构语句 = 数据库.prepare(`
    INSERT INTO tenants (
      full_name, short_name, logo_file, contact_name, contact_mobile,
      status, remark, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const 按手机号查询机构用户语句 = 数据库.prepare(`
    SELECT
      u.id,
      u.tenant_id,
      u.mobile,
      u.password_hash,
      u.role,
      u.status,
      u.platform_disabled,
      u.must_change_password,
      u.created_at,
      u.updated_at,
      t.status AS tenant_status
    FROM tenant_users u
    JOIN tenants t ON t.id = u.tenant_id
    WHERE u.mobile = ?
  `);
  const 写入机构用户会话语句 = 数据库.prepare(
    'INSERT INTO tenant_sessions (token_hash, tenant_user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  );
  const 查询机构用户会话语句 = 数据库.prepare(`
    SELECT
      s.expires_at,
      u.id,
      u.tenant_id,
      u.mobile,
      u.role,
      u.status,
      u.platform_disabled,
      u.must_change_password,
      t.status AS tenant_status
    FROM tenant_sessions s
    JOIN tenant_users u ON u.id = s.tenant_user_id
    JOIN tenants t ON t.id = u.tenant_id
    WHERE s.token_hash = ?
  `);
  const 机构用户详情语句 = 数据库.prepare(`
    SELECT
      id,
      tenant_id,
      mobile,
      name,
      role,
      CASE WHEN status = 'disabled' OR platform_disabled = 1 THEN 'disabled' ELSE 'enabled' END AS status,
      platform_disabled,
      must_change_password,
      created_at,
      updated_at
    FROM tenant_users
    WHERE id = ?
  `);
  const 机构账号列表语句 = 数据库.prepare(`
    SELECT
      id,
      tenant_id,
      mobile,
      name,
      role,
      CASE WHEN status = 'disabled' OR platform_disabled = 1 THEN 'disabled' ELSE 'enabled' END AS status,
      platform_disabled,
      must_change_password,
      created_at,
      updated_at
    FROM tenant_users
    WHERE tenant_id = ?
    ORDER BY id DESC
  `);
  const 新增机构管理员语句 = 数据库.prepare(`
    INSERT INTO tenant_users (
      tenant_id, mobile, password_hash, role, status, must_change_password, created_at, updated_at
    ) VALUES (?, ?, ?, 'tenant_admin', 'enabled', 1, ?, ?)
  `);
  const 新增机构普通账号语句 = 数据库.prepare(`
    INSERT INTO tenant_users (
      tenant_id, mobile, name, password_hash, role, status, must_change_password, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'tenant_viewer', 'enabled', 1, ?, ?)
  `);
  const 查询机构账号密码语句 = 数据库.prepare(`
    SELECT id, tenant_id, mobile, password_hash, role, status, must_change_password
    FROM tenant_users
    WHERE id = ?
  `);
  const 更新机构密码语句 = 数据库.prepare(`
    UPDATE tenant_users
    SET password_hash = ?, must_change_password = 0, updated_at = ?
    WHERE id = ?
  `);
  const 重置机构初始密码语句 = 数据库.prepare(`
    UPDATE tenant_users
    SET password_hash = ?, must_change_password = 1, updated_at = ?
    WHERE id = ?
  `);
  const 更新机构账号资料语句 = 数据库.prepare(`
    UPDATE tenant_users
    SET mobile = ?, name = ?, updated_at = ?
    WHERE id = ?
  `);
  const 更新机构账号状态语句 = 数据库.prepare(`
    UPDATE tenant_users
    SET status = ?, updated_at = ?
    WHERE id = ?
  `);
  const 更新机构账号平台停用语句 = 数据库.prepare(`
    UPDATE tenant_users
    SET platform_disabled = ?, updated_at = ?
    WHERE id = ?
  `);
  const 删除机构用户会话语句 = 数据库.prepare(
    'DELETE FROM tenant_sessions WHERE token_hash = ?',
  );
  const 删除机构全部用户会话语句 = 数据库.prepare(`
    DELETE FROM tenant_sessions
    WHERE tenant_user_id IN (SELECT id FROM tenant_users WHERE tenant_id = ?)
  `);
  const 删除机构用户全部会话语句 = 数据库.prepare(
    'DELETE FROM tenant_sessions WHERE tenant_user_id = ?',
  );

  const 平台模板标签列表语句 = 数据库.prepare(`
    SELECT id, name, color, sort_order, enabled, created_at, updated_at
    FROM platform_preset_tag_templates
    ORDER BY sort_order ASC, id ASC
  `);
  const 查询平台模板标签语句 = 数据库.prepare(`
    SELECT id, name, color, sort_order, enabled, created_at, updated_at
    FROM platform_preset_tag_templates
    WHERE id = ?
  `);
  const 新增平台模板标签语句 = 数据库.prepare(`
    INSERT INTO platform_preset_tag_templates (
      name, color, sort_order, enabled, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);
  const 更新平台模板标签语句 = 数据库.prepare(`
    UPDATE platform_preset_tag_templates
    SET name = ?, color = ?, sort_order = ?, enabled = ?, updated_at = ?
    WHERE id = ?
  `);
  const 机构预设标签列表语句 = 数据库.prepare(`
    SELECT id, tenant_id, name, color, sort_order, enabled, used_at, created_at, updated_at
    FROM tenant_preset_tags
    WHERE tenant_id = ?
    ORDER BY sort_order ASC, id ASC
  `);
  const 查询机构预设标签语句 = 数据库.prepare(`
    SELECT id, tenant_id, name, color, sort_order, enabled, used_at, created_at, updated_at
    FROM tenant_preset_tags
    WHERE id = ? AND tenant_id = ?
  `);
  const 新增机构预设标签语句 = 数据库.prepare(`
    INSERT INTO tenant_preset_tags (
      tenant_id, name, color, sort_order, enabled, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const 更新机构预设标签语句 = 数据库.prepare(`
    UPDATE tenant_preset_tags
    SET name = ?, color = ?, sort_order = ?, enabled = ?, updated_at = ?
    WHERE id = ? AND tenant_id = ?
  `);
  const 删除未使用机构预设标签语句 = 数据库.prepare(`
    DELETE FROM tenant_preset_tags
    WHERE id = ? AND tenant_id = ? AND used_at IS NULL
  `);
  const 机构患者可见预设标签语句 = 数据库.prepare(`
    SELECT pt.patient_id, t.id, t.name, t.color, t.sort_order
    FROM patient_preset_tags pt
    JOIN tenant_preset_tags t ON t.id = pt.preset_tag_id
    WHERE t.tenant_id = ? AND t.enabled = 1
    ORDER BY t.sort_order ASC, t.id ASC
  `);
  const 患者自定义标签列表语句 = 数据库.prepare(`
    SELECT id, patient_id, name
    FROM patient_custom_tags
    WHERE tenant_id = ?
    ORDER BY id ASC
  `);
  const 删除患者当前可选预设标签语句 = 数据库.prepare(`
    DELETE FROM patient_preset_tags
    WHERE patient_id = ?
      AND preset_tag_id IN (
        SELECT id FROM tenant_preset_tags WHERE tenant_id = ? AND enabled = 1
      )
  `);
  const 新增患者预设标签关联语句 = 数据库.prepare(`
    INSERT OR IGNORE INTO patient_preset_tags (patient_id, preset_tag_id, created_at)
    VALUES (?, ?, ?)
  `);
  const 标记机构预设标签已使用语句 = 数据库.prepare(`
    UPDATE tenant_preset_tags
    SET used_at = COALESCE(used_at, ?)
    WHERE id = ? AND tenant_id = ?
  `);
  const 删除患者自定义标签语句 = 数据库.prepare(`
    DELETE FROM patient_custom_tags
    WHERE patient_id = ? AND tenant_id = ?
  `);
  const 新增患者自定义标签语句 = 数据库.prepare(`
    INSERT INTO patient_custom_tags (tenant_id, patient_id, name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const 机构异常规则配置列表语句 = 数据库.prepare(`
    SELECT rule_code, enabled, updated_at
    FROM tenant_abnormal_rule_configs
    WHERE tenant_id = ?
    ORDER BY rule_code ASC
  `);
  const 保存机构异常规则配置语句 = 数据库.prepare(`
    INSERT INTO tenant_abnormal_rule_configs (tenant_id, rule_code, enabled, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(tenant_id, rule_code) DO UPDATE SET
      enabled = excluded.enabled,
      updated_at = excluded.updated_at
  `);
  const 规则任务设备患者语句 = 数据库.prepare(`
    SELECT
      td.id AS tenant_device_id,
      td.tenant_id,
      td.device_id,
      d.mac AS device_mac,
      d.name AS device_name,
      p.id AS patient_id,
      p.name AS patient_name,
      p.mobile AS patient_mobile,
      p.is_placeholder AS patient_is_placeholder,
      p.bound_at AS patient_bound_at,
      p.created_at AS patient_created_at
    FROM tenant_devices td
    JOIN devices d ON d.id = td.device_id
    LEFT JOIN patients p
      ON p.tenant_device_id = td.id AND p.tenant_id = td.tenant_id
    WHERE td.tenant_id = ?
    ORDER BY td.id ASC, p.id ASC
  `);

  const 写入审计语句 = 数据库.prepare(`
    INSERT INTO audit_logs (
      actor_user_id, actor_account, actor_role, action, target_type,
      target_id, target_account, details_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const 审计列表语句 = 数据库.prepare(`
    SELECT
      id, actor_user_id, actor_account, actor_role, action, target_type,
      target_id, target_account, details_json, created_at
    FROM audit_logs
    ORDER BY id DESC
  `);
  const 设备列表语句 = 数据库.prepare(`
    SELECT
      d.id,
      d.mac,
      d.model,
      d.name,
      d.tenant_id,
      t.full_name AS tenant_full_name,
      t.short_name AS tenant_short_name,
      d.created_at,
      d.updated_at
    FROM devices d
    LEFT JOIN tenants t ON t.id = d.tenant_id
    ORDER BY d.id DESC
  `);
  const 查询设备语句 = 数据库.prepare(`
    SELECT
      d.id,
      d.mac,
      d.model,
      d.name,
      d.tenant_id,
      t.full_name AS tenant_full_name,
      t.short_name AS tenant_short_name,
      d.created_at,
      d.updated_at
    FROM devices d
    LEFT JOIN tenants t ON t.id = d.tenant_id
    WHERE d.id = ?
  `);
  const 按MAC查询设备语句 = 数据库.prepare(`
    SELECT
      d.id,
      d.mac,
      d.model,
      d.name,
      d.tenant_id,
      t.full_name AS tenant_full_name,
      t.short_name AS tenant_short_name,
      d.created_at,
      d.updated_at
    FROM devices d
    LEFT JOIN tenants t ON t.id = d.tenant_id
    WHERE d.mac = ? COLLATE NOCASE
  `);
  const 新增设备语句 = 数据库.prepare(`
    INSERT INTO devices (mac, model, name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const 更新设备语句 = 数据库.prepare(`
    UPDATE devices
    SET mac = ?, model = ?, name = ?, updated_at = ?
    WHERE id = ?
  `);
  const 认领设备语句 = 数据库.prepare(`
    UPDATE devices
    SET tenant_id = ?, updated_at = ?
    WHERE id = ? AND tenant_id IS NULL
  `);
  const 新增机构设备语句 = 数据库.prepare(`
    INSERT INTO tenant_devices (tenant_id, device_id, created_at, updated_at)
    VALUES (?, ?, ?, ?)
  `);
  const 新增占位患者语句 = 数据库.prepare(`
    INSERT INTO patients (
      tenant_id, tenant_device_id, device_mac, name, mobile, remark,
      is_placeholder, created_at, updated_at
    ) VALUES (?, ?, ?, '', NULL, '', 1, ?, ?)
  `);
  const 归档患者设备关联语句 = 数据库.prepare(`
    UPDATE patients
    SET tenant_device_id = NULL, device_mac = NULL, updated_at = ?
    WHERE id = ? AND tenant_device_id = ?
  `);
  const 患者关联查询字段 = `
    p.id, p.tenant_id, p.tenant_device_id, p.device_mac,
    p.name, p.mobile, p.remark, p.is_placeholder, p.bound_at, p.recent_score,
    p.created_at, p.updated_at,
    td.id AS linked_tenant_device_id,
    d.id AS linked_device_id,
    d.mac AS linked_device_mac,
    d.model AS linked_device_model,
    d.name AS linked_device_name,
    t.full_name AS tenant_full_name,
    t.short_name AS tenant_short_name
  `;
  const 查询患者语句 = 数据库.prepare(`
    SELECT
      p.id, p.tenant_id, p.tenant_device_id, p.device_mac,
      p.name, p.mobile, p.remark, p.is_placeholder, p.bound_at, p.recent_score,
      p.created_at, p.updated_at
    FROM patients p
    WHERE p.id = ?
  `);
  const 查询机构患者语句 = 数据库.prepare(`
    SELECT ${患者关联查询字段}
    FROM patients p
    LEFT JOIN tenants t ON t.id = p.tenant_id
    LEFT JOIN tenant_devices td ON td.id = p.tenant_device_id AND td.tenant_id = p.tenant_id
    LEFT JOIN devices d ON d.id = td.device_id
    WHERE p.id = ? AND p.tenant_id = ?
  `);
  const 查询任意机构患者语句 = 数据库.prepare(`
    SELECT ${患者关联查询字段}
    FROM patients p
    LEFT JOIN tenants t ON t.id = p.tenant_id
    LEFT JOIN tenant_devices td ON td.id = p.tenant_device_id AND td.tenant_id = p.tenant_id
    LEFT JOIN devices d ON d.id = td.device_id
    WHERE p.id = ?
  `);
  const 机构患者列表语句 = 数据库.prepare(`
    SELECT ${患者关联查询字段}
    FROM patients p
    LEFT JOIN tenants t ON t.id = p.tenant_id
    LEFT JOIN tenant_devices td ON td.id = p.tenant_device_id AND td.tenant_id = p.tenant_id
    LEFT JOIN devices d ON d.id = td.device_id
    WHERE p.tenant_id = ?
    ORDER BY p.id DESC
  `);
  const 更新患者外部手机号语句 = 数据库.prepare(`
    UPDATE patients
    SET mobile = ?, is_placeholder = 0, bound_at = COALESCE(bound_at, ?), updated_at = ?
    WHERE id = ? AND (mobile IS NOT ? OR is_placeholder <> 0)
  `);
  const 更新患者基本信息语句 = 数据库.prepare(`
    UPDATE patients
    SET name = ?, remark = ?, updated_at = ?
    WHERE id = ? AND tenant_id = ?
  `);
  const 新增患者备注语句 = 数据库.prepare(`
    INSERT INTO patient_remarks (tenant_id, patient_id, content, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const 删除机构患者语句 = 数据库.prepare(`
    DELETE FROM patients
    WHERE id = ? AND tenant_id = ?
  `);
  const 删除任意机构患者语句 = 数据库.prepare('DELETE FROM patients WHERE id = ?');
  const 机构设备列表语句 = 数据库.prepare(`
    SELECT
      td.id,
      td.tenant_id,
      td.device_id,
      d.mac,
      d.model,
      d.name,
      p.id AS patient_id,
      p.name AS patient_name,
      p.mobile AS patient_mobile,
      p.is_placeholder AS patient_is_placeholder,
      td.created_at,
      td.updated_at
    FROM tenant_devices td
    JOIN devices d ON d.id = td.device_id
    LEFT JOIN patients p ON p.tenant_device_id = td.id
    WHERE td.tenant_id = ?
    ORDER BY td.id DESC
  `);
  const 查询机构设备语句 = 数据库.prepare(`
    SELECT td.id, td.tenant_id, td.device_id, d.mac
    FROM tenant_devices td
    JOIN devices d ON d.id = td.device_id
    WHERE td.id = ? AND td.tenant_id = ?
  `);
  const 清空机构设备患者关联语句 = 数据库.prepare(`
    UPDATE patients
    SET tenant_device_id = NULL, device_mac = NULL, updated_at = ?
    WHERE tenant_device_id = ?
  `);
  const 释放设备占用语句 = 数据库.prepare(`
    UPDATE devices
    SET tenant_id = NULL, updated_at = ?
    WHERE id = ?
  `);
  const 删除机构设备语句 = 数据库.prepare('DELETE FROM tenant_devices WHERE id = ?');
  const 清空全局设备患者关联语句 = 数据库.prepare(`
    UPDATE patients
    SET tenant_device_id = NULL, device_mac = NULL, updated_at = ?
    WHERE tenant_device_id IN (
      SELECT id FROM tenant_devices WHERE device_id = ?
    )
  `);
  const 删除设备机构关联语句 = 数据库.prepare('DELETE FROM tenant_devices WHERE device_id = ?');
  const 删除全局设备语句 = 数据库.prepare('DELETE FROM devices WHERE id = ?');

  return {
    Logo目录,
    查询用户(账号) {
      return 查询用户语句.get(账号, 账号);
    },
    查询平台账号(编号) {
      return 查询平台账号语句.get(编号);
    },
    查询平台账号密码(编号) {
      return 查询平台账号密码语句.get(编号);
    },
    平台账号列表() {
      return 平台账号列表语句.all();
    },
    按手机号查询平台账号(手机号) {
      return 按手机号查询平台账号语句.get(手机号);
    },
    创建平台账号(账号) {
      const 时间 = 当前时间();
      const 结果 = 新增平台账号语句.run(
        账号.mobile,
        账号.mobile,
        生成密码摘要('888888'),
        账号.role,
        账号.status,
        时间,
        时间,
      );
      return 查询平台账号语句.get(Number(结果.lastInsertRowid));
    },
    更新平台账号(编号, 账号) {
      const 当前账号 = 查询平台账号语句.get(编号);
      if (!当前账号) return null;
      const 登录名 = 当前账号.username === 'admin' ? 'admin' : 账号.mobile;
      更新平台账号语句.run(登录名, 账号.mobile, 账号.role, 账号.status, 当前时间(), 编号);
      return 查询平台账号语句.get(编号);
    },
    修改密码并清除会话(用户编号, 新密码) {
      更新密码语句.run(生成密码摘要(新密码), 当前时间(), 用户编号);
      删除用户会话语句.run(用户编号);
    },
    创建会话(用户编号) {
      const 令牌 = randomBytes(32).toString('base64url');
      const 令牌摘要 = 计算会话摘要(令牌);
      const 过期时间 = Date.now() + 会话有效期毫秒;
      写入会话语句.run(令牌摘要, 用户编号, 过期时间, 当前时间());
      return { 令牌, 最大有效期秒: Math.floor(会话有效期毫秒 / 1000) };
    },
    查询有效会话(令牌) {
      if (!令牌) return null;
      const 令牌摘要 = 计算会话摘要(令牌);
      const 记录 = 查询会话语句.get(令牌摘要);
      if (!记录) return null;
      if (记录.expires_at <= Date.now() || 记录.status !== 'enabled') {
        删除会话语句.run(令牌摘要);
        return null;
      }
      return 记录;
    },
    清除会话(令牌) {
      if (令牌) 删除会话语句.run(计算会话摘要(令牌));
    },
    清除用户会话(用户编号) {
      删除用户会话语句.run(用户编号);
    },
    清除机构用户会话(令牌) {
      if (令牌) 删除机构用户会话语句.run(计算会话摘要(令牌));
    },
    按手机号查询机构用户(手机号) {
      return 按手机号查询机构用户语句.get(手机号);
    },
    创建机构管理员(机构编号, 手机号) {
      const 时间 = 当前时间();
      const 结果 = 新增机构管理员语句.run(
        机构编号,
        手机号,
        生成密码摘要('888888'),
        时间,
        时间,
      );
      return 机构用户详情语句.get(Number(结果.lastInsertRowid));
    },
    创建机构普通账号(机构编号, 手机号, 姓名) {
      const 时间 = 当前时间();
      const 结果 = 新增机构普通账号语句.run(
        机构编号,
        手机号,
        姓名,
        生成密码摘要('888888'),
        时间,
        时间,
      );
      return 机构用户详情语句.get(Number(结果.lastInsertRowid));
    },
    查询机构账号密码(编号) {
      return 查询机构账号密码语句.get(编号);
    },
    查询机构账号(编号) {
      return 机构用户详情语句.get(编号);
    },
    机构账号列表(机构编号) {
      return 机构账号列表语句.all(机构编号);
    },
    更新机构账号资料(编号, 手机号, 姓名) {
      更新机构账号资料语句.run(手机号, 姓名, 当前时间(), 编号);
      return 机构用户详情语句.get(编号);
    },
    更新机构账号状态(编号, 状态) {
      数据库.exec('BEGIN IMMEDIATE');
      try {
        const 结果 = 更新机构账号状态语句.run(状态, 当前时间(), 编号);
        if (结果.changes && 状态 === 'disabled') {
          删除机构用户全部会话语句.run(编号);
        }
        数据库.exec('COMMIT');
        return 机构用户详情语句.get(编号);
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
    },
    设置机构账号平台停用(编号, 停用) {
      数据库.exec('BEGIN IMMEDIATE');
      try {
        更新机构账号平台停用语句.run(停用 ? 1 : 0, 当前时间(), 编号);
        if (停用) {
          删除机构用户全部会话语句.run(编号);
        }
        数据库.exec('COMMIT');
        return 机构用户详情语句.get(编号);
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
    },
    重置机构账号密码(编号) {
      数据库.exec('BEGIN IMMEDIATE');
      try {
        重置机构初始密码语句.run(生成密码摘要('888888'), 当前时间(), 编号);
        删除机构用户全部会话语句.run(编号);
        数据库.exec('COMMIT');
        return 机构用户详情语句.get(编号);
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
    },
    修改机构密码并清除会话(用户编号, 新密码) {
      更新机构密码语句.run(生成密码摘要(新密码), 当前时间(), 用户编号);
      删除机构用户全部会话语句.run(用户编号);
    },
    创建机构用户会话(用户编号) {
      const 令牌 = randomBytes(32).toString('base64url');
      const 令牌摘要 = 计算会话摘要(令牌);
      const 过期时间 = Date.now() + 会话有效期毫秒;
      写入机构用户会话语句.run(令牌摘要, 用户编号, 过期时间, 当前时间());
      return { 令牌, 最大有效期秒: Math.floor(会话有效期毫秒 / 1000) };
    },
    查询有效机构用户会话(令牌) {
      if (!令牌) return null;
      const 令牌摘要 = 计算会话摘要(令牌);
      const 记录 = 查询机构用户会话语句.get(令牌摘要);
      if (!记录) return null;
      if (
        记录.expires_at <= Date.now() ||
        记录.status !== 'enabled' ||
        记录.platform_disabled === 1 ||
        记录.tenant_status !== 'enabled'
      ) {
        删除机构用户会话语句.run(令牌摘要);
        return null;
      }
      return 记录;
    },
    写入审计记录(记录) {
      写入审计语句.run(
        记录.actorUserId ?? null,
        记录.actorAccount,
        记录.actorRole,
        记录.action,
        记录.targetType,
        记录.targetId ?? null,
        记录.targetAccount ?? null,
        JSON.stringify(记录.details ?? {}),
        当前时间(),
      );
    },
    审计记录列表() {
      return 审计列表语句.all();
    },
    设备列表() {
      return 设备列表语句.all();
    },
    查询设备(编号) {
      return 查询设备语句.get(编号);
    },
    按MAC查询设备(mac) {
      return 按MAC查询设备语句.get(mac);
    },
    创建设备(设备) {
      const 时间 = 当前时间();
      const 结果 = 新增设备语句.run(设备.mac, 设备.model, 设备.name, 时间, 时间);
      return 查询设备语句.get(Number(结果.lastInsertRowid));
    },
    更新设备(编号, 设备) {
      更新设备语句.run(设备.mac, 设备.model, 设备.name, 当前时间(), 编号);
      return 查询设备语句.get(编号);
    },
    批量创建设备(设备列表) {
      const 编号列表 = [];
      数据库.exec('BEGIN IMMEDIATE');
      try {
        for (const 设备 of 设备列表) {
          const 时间 = 当前时间();
          const 结果 = 新增设备语句.run(设备.mac, 设备.model, 设备.name, 时间, 时间);
          编号列表.push(Number(结果.lastInsertRowid));
        }
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
      return 编号列表.map((编号) => 查询设备语句.get(编号));
    },
    查询患者(编号) {
      return 查询患者语句.get(编号);
    },
    创建机构设备占位患者(机构编号, 机构设备编号, mac) {
      const 时间 = 当前时间();
      const 结果 = 新增占位患者语句.run(机构编号, 机构设备编号, mac, 时间, 时间);
      return 查询患者语句.get(Number(结果.lastInsertRowid));
    },
    解绑机构设备患者并建立占位(机构编号, 机构设备编号, 患者编号, mac) {
      数据库.exec('BEGIN IMMEDIATE');
      try {
        const 时间 = 当前时间();
        归档患者设备关联语句.run(时间, 患者编号, 机构设备编号);
        const 结果 = 新增占位患者语句.run(机构编号, 机构设备编号, mac, 时间, 时间);
        数据库.exec('COMMIT');
        return 查询患者语句.get(Number(结果.lastInsertRowid));
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
    },
    更新患者外部手机号(编号, 手机号) {
      const 时间 = 当前时间();
      更新患者外部手机号语句.run(手机号, 时间, 时间, 编号, 手机号);
      return 查询患者语句.get(编号);
    },
    查询机构患者(机构编号, 患者编号) {
      return 查询机构患者语句.get(患者编号, 机构编号);
    },
    查询任意机构患者(患者编号) {
      return 查询任意机构患者语句.get(患者编号);
    },
    机构患者列表(机构编号) {
      return 机构患者列表语句.all(机构编号);
    },
    机构患者可见预设标签(机构编号) {
      return 机构患者可见预设标签语句.all(机构编号);
    },
    机构患者自定义标签列表(机构编号) {
      return 患者自定义标签列表语句.all(机构编号);
    },
    更新机构患者(机构编号, 患者编号, 输入) {
      const 原患者 = 查询机构患者语句.get(患者编号, 机构编号);
      if (!原患者) return null;
      const 时间 = 当前时间();
      const 新姓名 = Object.hasOwn(输入, 'name') ? 输入.name : 原患者.name;
      const 新备注 = Object.hasOwn(输入, 'remark') ? 输入.remark : 原患者.remark;
      数据库.exec('BEGIN IMMEDIATE');
      try {
        更新患者基本信息语句.run(新姓名, 新备注, 时间, 患者编号, 机构编号);
        if (Object.hasOwn(输入, 'remark') && 新备注.trim()) {
          新增患者备注语句.run(机构编号, 患者编号, 新备注, 时间, 时间);
        }
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
      return 查询机构患者语句.get(患者编号, 机构编号);
    },
    更新机构患者标签(机构编号, 患者编号, 标签输入) {
      const 原患者 = 查询机构患者语句.get(患者编号, 机构编号);
      if (!原患者) return null;
      const 时间 = 当前时间();
      数据库.exec('BEGIN IMMEDIATE');
      try {
        删除患者当前可选预设标签语句.run(患者编号, 机构编号);
        for (const 标签编号 of 标签输入.presetTagIds) {
          新增患者预设标签关联语句.run(患者编号, 标签编号, 时间);
          标记机构预设标签已使用语句.run(时间, 标签编号, 机构编号);
        }
        删除患者自定义标签语句.run(患者编号, 机构编号);
        for (const 名称 of 标签输入.customTags) {
          新增患者自定义标签语句.run(机构编号, 患者编号, 名称, 时间, 时间);
        }
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
      return 查询机构患者语句.get(患者编号, 机构编号);
    },
    删除机构患者(机构编号, 患者编号) {
      const 目标 = 查询机构患者语句.get(患者编号, 机构编号);
      if (!目标) return null;
      数据库.exec('BEGIN IMMEDIATE');
      try {
        删除机构患者语句.run(患者编号, 机构编号);
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
      return 目标;
    },
    删除任意机构患者(患者编号) {
      const 目标 = 查询任意机构患者语句.get(患者编号);
      if (!目标) return null;
      数据库.exec('BEGIN IMMEDIATE');
      try {
        删除任意机构患者语句.run(患者编号);
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
      return 目标;
    },
    机构设备列表(机构编号) {
      return 机构设备列表语句.all(机构编号);
    },
    删除机构设备(机构编号, 机构设备编号) {
      const 目标 = 查询机构设备语句.get(机构设备编号, 机构编号);
      if (!目标) return null;
      数据库.exec('BEGIN IMMEDIATE');
      try {
        const 时间 = 当前时间();
        清空机构设备患者关联语句.run(时间, 目标.id);
        释放设备占用语句.run(时间, 目标.device_id);
        删除机构设备语句.run(目标.id);
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
      return { id: 目标.id, deviceId: 目标.device_id, mac: 目标.mac };
    },
    删除全局设备(设备编号) {
      const 目标 = 查询设备语句.get(设备编号);
      if (!目标) return null;
      数据库.exec('BEGIN IMMEDIATE');
      try {
        const 时间 = 当前时间();
        清空全局设备患者关联语句.run(时间, 目标.id);
        删除设备机构关联语句.run(目标.id);
        删除全局设备语句.run(目标.id);
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
      return { id: 目标.id, mac: 目标.mac };
    },
    导入机构设备(机构编号, 候选列表) {
      const 已导入编号 = [];
      const 忽略行 = [];
      数据库.exec('BEGIN IMMEDIATE');
      try {
        for (const 候选 of 候选列表) {
          const 设备 = 按MAC查询设备语句.get(候选.mac);
          const 基础结果 = { line: 候选.line, mac: 候选.mac };
          if (!设备) {
            忽略行.push({
              ...基础结果,
              code: 'NOT_IN_CATALOG',
              message: '总后台设备目录中不存在该 MAC',
            });
            continue;
          }
          if (设备.tenant_id === 机构编号) {
            忽略行.push({
              ...基础结果,
              code: 'ALREADY_IMPORTED',
              message: '该 MAC 已由本机构导入',
            });
            continue;
          }
          if (设备.tenant_id !== null) {
            忽略行.push({
              ...基础结果,
              code: 'OCCUPIED_BY_OTHER_TENANT',
              message: '该 MAC 已被其他机构导入',
            });
            continue;
          }

          const 时间 = 当前时间();
          const 认领结果 = 认领设备语句.run(机构编号, 时间, 设备.id);
          if (认领结果.changes !== 1) {
            忽略行.push({
              ...基础结果,
              code: 'OCCUPIED_BY_OTHER_TENANT',
              message: '该 MAC 已被其他机构导入',
            });
            continue;
          }
          const 机构设备结果 = 新增机构设备语句.run(机构编号, 设备.id, 时间, 时间);
          const 机构设备编号 = Number(机构设备结果.lastInsertRowid);
          新增占位患者语句.run(机构编号, 机构设备编号, 设备.mac, 时间, 时间);
          已导入编号.push(机构设备编号);
        }
        数据库.exec('COMMIT');
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }

      const 已导入集合 = new Set(已导入编号);
      return {
        items: 机构设备列表语句.all(机构编号).filter((记录) => 已导入集合.has(记录.id)),
        ignoredRows: 忽略行,
      };
    },
    机构列表() {
      return 列表机构语句.all();
    },
    查询机构(编号) {
      return 机构详情语句.get(编号);
    },
    更新机构状态(编号, 状态) {
      数据库.exec('BEGIN IMMEDIATE');
      try {
        const 结果 = 更新机构状态语句.run(状态, 当前时间(), 编号);
        if (结果.changes && 状态 === 'disabled') {
          删除机构全部用户会话语句.run(编号);
        }
        数据库.exec('COMMIT');
        return 机构详情语句.get(编号);
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
    },
    按全称查询机构(全称) {
      return 按全称查机构语句.get(全称);
    },
    平台模板标签列表() {
      return 平台模板标签列表语句.all();
    },
    查询平台模板标签(编号) {
      return 查询平台模板标签语句.get(编号);
    },
    新增平台模板标签(标签) {
      const 时间 = 当前时间();
      const 结果 = 新增平台模板标签语句.run(
        标签.name,
        标签.color,
        标签.sortOrder,
        标签.enabled ? 1 : 0,
        时间,
        时间,
      );
      return 查询平台模板标签语句.get(Number(结果.lastInsertRowid));
    },
    更新平台模板标签(编号, 标签) {
      更新平台模板标签语句.run(
        标签.name,
        标签.color,
        标签.sortOrder,
        标签.enabled ? 1 : 0,
        当前时间(),
        编号,
      );
      return 查询平台模板标签语句.get(编号);
    },
    机构预设标签列表(机构编号) {
      return 机构预设标签列表语句.all(机构编号);
    },
    查询机构预设标签(机构编号, 标签编号) {
      return 查询机构预设标签语句.get(标签编号, 机构编号);
    },
    新增机构预设标签(机构编号, 标签) {
      const 时间 = 当前时间();
      const 结果 = 新增机构预设标签语句.run(
        机构编号,
        标签.name,
        标签.color,
        标签.sortOrder,
        标签.enabled ? 1 : 0,
        时间,
        时间,
      );
      return 查询机构预设标签语句.get(Number(结果.lastInsertRowid), 机构编号);
    },
    更新机构预设标签(机构编号, 标签编号, 标签) {
      更新机构预设标签语句.run(
        标签.name,
        标签.color,
        标签.sortOrder,
        标签.enabled ? 1 : 0,
        当前时间(),
        标签编号,
        机构编号,
      );
      return 查询机构预设标签语句.get(标签编号, 机构编号);
    },
    删除未使用机构预设标签(机构编号, 标签编号) {
      return 删除未使用机构预设标签语句.run(标签编号, 机构编号).changes > 0;
    },
    机构异常规则配置列表(机构编号) {
      return 机构异常规则配置列表语句.all(机构编号);
    },
    保存机构异常规则配置(机构编号, 规则编号, enabled) {
      const 时间 = 当前时间();
      保存机构异常规则配置语句.run(机构编号, 规则编号, enabled ? 1 : 0, 时间);
      return { rule_code: 规则编号, enabled: enabled ? 1 : 0, updated_at: 时间 };
    },
    规则任务设备患者列表(机构编号) {
      return 规则任务设备患者语句.all(机构编号);
    },
    创建异常事件(事件) {
      确保异常事件表(数据库);
      const 插入语句 = 数据库.prepare(`
        INSERT INTO abnormal_events (
          tenant_id, patient_id, tenant_device_id, device_id, device_mac,
          rule_code, event_code, rule_name, hit_status, eval_date,
          source_report_id, occur_time, is_read, idempotency_key,
          evidence_json, detail, created_at, updated_at, deleted
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(tenant_id, idempotency_key) DO NOTHING
      `);
      const 结果 = 插入语句.run(
        事件.租户编号,
        事件.患者编号,
        事件.机构设备编号,
        事件.全局设备编号 ?? null,
        事件.设备MAC,
        事件.规则编号,
        事件.事件编码,
        事件.规则名称,
        事件.命中状态,
        事件.评估日期,
        事件.来源报告编号 ?? null,
        事件.发生时间,
        事件.幂等键,
        事件.证据JSON,
        事件.描述,
        事件.创建时间,
        事件.更新时间,
      );
      return { created: Number(结果.changes) > 0 };
    },
    机构异常事件列表(机构编号) {
      return 查询机构异常事件列表(数据库, 机构编号);
    },
    查询机构异常事件(机构编号, 事件编号) {
      return 查询机构异常事件单条(数据库, 机构编号, 事件编号);
    },
    标记机构异常事件已读(机构编号, 事件编号列表, 阅读人) {
      return 执行标记机构异常事件已读(数据库, 机构编号, 事件编号列表, 阅读人);
    },
    全部标记机构异常事件已读(机构编号, 阅读人) {
      return 执行全部标记机构异常事件已读(数据库, 机构编号, 阅读人);
    },
    更新机构异常事件备注(机构编号, 事件编号, 备注, 作者) {
      return 执行更新机构异常事件备注(数据库, 机构编号, 事件编号, 备注, 作者);
    },
    创建机构(机构) {
      const 时间 = 当前时间();
      数据库.exec('BEGIN IMMEDIATE');
      try {
        const 结果 = 新增机构语句.run(
          机构.fullName,
          机构.shortName,
          机构.logoFile,
          机构.contactName,
          机构.contactMobile,
          机构.status,
          机构.remark,
          时间,
          时间,
        );
        const 机构编号 = Number(结果.lastInsertRowid);
        for (const 模板标签 of 平台模板标签列表语句.all()) {
          新增机构预设标签语句.run(
            机构编号,
            模板标签.name,
            模板标签.color,
            模板标签.sort_order,
            模板标签.enabled,
            时间,
            时间,
          );
        }
        数据库.exec('COMMIT');
        return 机构详情语句.get(机构编号);
      } catch (错误) {
        数据库.exec('ROLLBACK');
        throw 错误;
      }
    },
    关闭() {
      数据库.close();
    },
  };
}
