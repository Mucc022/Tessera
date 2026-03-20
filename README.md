# Tessera 图样编码库（Supabase 同步版）

这是一个可部署在 GitHub Pages 的个人记忆图库，支持手机与电脑端同步。

## 1. 项目位置

`C:\Mark\Softwares\Productivity\Learning Project\Tessera`

## 2. 已实现功能

- 上传图片并绑定关键词（中文可用）
- 多关键词搜索
- 置顶图样
- 编辑与撤销上次编辑
- 复制图片到剪贴板（浏览器支持时）
- 粘贴方框预览
- Supabase 云端同步（跨设备）
- 邮箱魔法链接登录

## 3. Supabase 一次性配置

1. 在 Supabase 创建项目。
2. 打开 `SQL Editor`，执行 [supabase-setup.sql](./supabase-setup.sql)。
3. 在 `Authentication -> URL Configuration` 添加：
   - `Site URL`：`https://mucc022.github.io/Tessera/`
   - `Redirect URLs`：`https://mucc022.github.io/Tessera/*`
4. 在 `Authentication -> Providers -> Email` 确认 Email 登录可用。
5. 在 `Project Settings -> API` 复制：
   - `Project URL`
   - `anon public key`

## 4. 网页端如何连接

1. 打开站点：`https://mucc022.github.io/Tessera/`
2. 在“云端同步设置（Supabase）”填入 URL 与 Anon Key，点“保存并连接”。
3. 输入邮箱并发送登录链接。
4. 在邮箱点击链接回到页面后，即可上传、编辑、删除与同步。

## 5. 本地开发

```powershell
cd "C:\Mark\Softwares\Productivity\Learning Project\Tessera"
python -m http.server 5173
```

浏览器访问：`http://127.0.0.1:5173`

## 6. 数据说明

- 图片文件：Supabase Storage 私有桶 `tile-images`
- 图样记录：Postgres 表 `public.tiles`
- 访问控制：RLS（只允许登录用户访问自己的数据）

## 7. 发布

本项目已启用 GitHub Pages，来自 `main` 分支根目录。

```powershell
cd "C:\Mark\Softwares\Productivity\Learning Project\Tessera"
git add .
git commit -m "update"
git push origin main
```

推送后会自动更新站点。
