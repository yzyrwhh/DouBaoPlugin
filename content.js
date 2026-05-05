// 豆包对话导航侧边栏 - 核心脚本

(function() {
    'use strict';

    // ==================== 配置常量 ====================
    const CONFIG = {
        SIDEBAR_WIDTH: 220,           // 侧边栏宽度
        MAX_TITLE_LENGTH: 25,         // 标题最大长度
        DEBOUNCE_DELAY: 1000,         // 防抖延迟（毫秒）- 增加到1秒降低CPU占用
        STORAGE_KEY: 'doubao_conversations', // 存储键名
        OBSERVE_CONFIG: {             // MutationObserver配置 - 优化性能
            childList: true,
            subtree: false,           // 关闭子树监听，大幅降低开销
            characterData: false      // 关闭文本变化监听
        }
    };

    // ==================== 状态管理 ====================
    let conversations = [];           // 对话列表
    let sidebarVisible = true;        // 侧边栏可见性
    let observer = null;              // DOM观察器
    let debounceTimer = null;         // 防抖定时器
    let currentUrl = '';              // 当前页面URL
    let isLoadingMessages = false;    // 是否正在加载消息
    let sidebarScrollTop = 0;         // 侧边栏滚动位置

    // ==================== 工具函数 ====================
    
    /**
     * 防抖函数
     */
    function debounce(func, delay) {
        return function(...args) {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => func.apply(this, args), delay);
        };
    }

    /**
     * 截断文本
     */
    function truncateText(text, maxLength) {
        if (!text) return '空对话';
        text = text.trim();
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength) + '...';
    }

    /**
     * 生成唯一ID
     */
    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    }

    /**
     * 格式化时间
     */
    function formatTime(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const diff = now - date;
        
        if (diff < 60000) return '刚刚';
        if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前';
        if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前';
        
        return `${date.getMonth() + 1}/${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
    }

    // ==================== 数据存储 ====================
    
    /**
     * 保存对话列表到本地存储
     */
    function saveConversations() {
        try {
            const data = {
                url: currentUrl,
                conversations: conversations
            };
            localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(data));
        } catch (e) {
            console.error('保存对话失败:', e);
        }
    }

    /**
     * 从本地存储加载对话列表
     */
    function loadConversations() {
        try {
            const data = localStorage.getItem(CONFIG.STORAGE_KEY);
            if (data) {
                const parsed = JSON.parse(data);
                // 只有URL匹配时才加载缓存
                if (parsed.url === currentUrl) {
                    conversations = parsed.conversations || [];
                } else {
                    conversations = [];
                }
            }
        } catch (e) {
            console.error('加载对话失败:', e);
            conversations = [];
        }
    }

    /**
     * 检测URL变化，切换对话时清空数据
     */
    function checkUrlChange() {
        const newUrl = window.location.href;
        if (newUrl !== currentUrl && currentUrl !== '') {
            console.log('[豆包导航] 检测到页面切换，清空旧数据');
            conversations = [];
            currentUrl = newUrl;
            
            // 切换对话后，等待页面渲染完成再重新扫描
            setTimeout(() => {
                loadAllMessages();
            }, 300);
        } else if (currentUrl === '') {
            currentUrl = newUrl;
        }
    }

    // ==================== DOM操作 ====================
    
    /**
     * 查找用户消息元素
     */
    function findUserMessages() {
        // 只从聊天主区域查找，避开豆包自带的侧边栏
        const chatMain = document.querySelector('main[data-container-name="main"]') || 
                         document.querySelector('main');
        
        if (!chatMain) {
            console.log('[豆包导航] 未找到聊天主区域');
            return [];
        }
        
        // 尝试多种选择器来定位用户消息
        const selectors = [
            '[data-message-id]',  // 首选：有message-id属性的
            '[class*="user"]',    // 备选：包含user的类
            '.message-item',      // 备选：消息项
        ];
        
        let allMessages = [];
        for (const selector of selectors) {
            const found = chatMain.querySelectorAll(selector);
            if (found.length > 0) {
                allMessages = Array.from(found);
                console.log(`[豆包导航] 使用选择器 "${selector}" 找到 ${found.length} 个元素`);
                break;
            }
        }
        
        if (allMessages.length === 0) {
            console.log('[豆包导航] 未找到任何消息元素，尝试全局搜索...');
            // 最后手段：查找所有包含 justify-end 的元素
            allMessages = Array.from(document.querySelectorAll('.justify-end')); 
        }
        
        // 过滤出用户消息：父元素必须包含justify-end（靠右对齐）
        const userMessages = allMessages.filter(el => {
            const flexParent = el.closest('.flex-row');
            return flexParent && flexParent.className.includes('justify-end');
        });
        
        console.log(`[DOM查找] 找到 ${userMessages.length} 个用户消息`);
        
        return userMessages;
    }

    /**
     * 提取对话内容
     */
    function extractConversationText(element) {
        // 尝试获取纯文本内容
        const text = element.textContent || element.innerText || '';
        return text.trim();
    }

    /**
     * 滚动到指定元素
     */
    function scrollToElement(element) {
        if (!element) return;
        
        // 确保元素有scrollIntoView方法
        if (typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({
                behavior: 'smooth',
                block: 'center'
            });
        } else if (element.parentNode) {
            // 如果当前元素不能滚动，尝试滚动其父容器
            element.parentNode.scrollIntoView({
                behavior: 'smooth',
                block: 'center'
            });
        }

        // 添加高亮效果
        element.style.transition = 'background-color 0.3s';
        const originalBg = element.style.backgroundColor;
        element.style.backgroundColor = '#fff3cd';
        
        setTimeout(() => {
            element.style.backgroundColor = originalBg;
        }, 2000);
    }

    // ==================== 侧边栏UI ====================
    
    /**
     * 创建侧边栏容器
     */
    function createSidebar() {
        const sidebar = document.createElement('div');
        sidebar.id = 'doubao-sidebar';
        sidebar.className = 'doubao-sidebar';
        
        sidebar.innerHTML = `
            <div class="sidebar-header">
                <h3>对话导航</h3>
                <button id="sidebar-toggle" class="sidebar-btn" title="隐藏侧边栏">◀</button>
            </div>
            <div class="sidebar-search">
                <input type="text" id="sidebar-search-input" placeholder="搜索对话..." />
            </div>
            <div class="sidebar-content" id="sidebar-content">
                <div class="empty-tip">暂无对话记录</div>
            </div>
            <div class="sidebar-footer">
                <span class="conversation-count">0 条对话</span>
            </div>
        `;

        document.body.appendChild(sidebar);
        
        // 绑定事件
        bindSidebarEvents();
        
        return sidebar;
    }

    /**
     * 创建切换按钮（侧边栏隐藏时显示）
     */
    function createToggleButton() {
        const toggleBtn = document.createElement('button');
        toggleBtn.id = 'doubao-sidebar-toggle-btn';
        toggleBtn.className = 'doubao-sidebar-toggle-btn';
        toggleBtn.innerHTML = '▶';
        toggleBtn.title = '显示侧边栏';
        
        toggleBtn.addEventListener('click', () => {
            showSidebar();
        });
        
        document.body.appendChild(toggleBtn);
        return toggleBtn;
    }

    /**
     * 渲染对话列表
     */
    function renderConversationList(filterText = '') {
        const contentEl = document.getElementById('sidebar-content');
        if (!contentEl) return;

        // 过滤对话
        const filtered = conversations.filter(conv => {
            if (!filterText) return true;
            return conv.title.toLowerCase().includes(filterText.toLowerCase());
        });

        if (filtered.length === 0) {
            contentEl.innerHTML = '<div class="empty-tip">未找到匹配的对话</div>';
            updateCount(0);
            return;
        }

        contentEl.innerHTML = filtered.map((conv, index) => `
            <div class="conversation-item" data-id="${conv.id}" data-index="${index}">
                <div class="conversation-title">${escapeHtml(conv.title)}</div>
                <div class="conversation-time">${formatTime(conv.timestamp)}</div>
            </div>
        `).join('');

        // 绑定点击事件
        contentEl.querySelectorAll('.conversation-item').forEach(item => {
            item.addEventListener('click', () => {
                const id = item.getAttribute('data-id');
                navigateToConversation(id);
            });
        });

        updateCount(filtered.length);
        
        // 监听侧边栏滚动
        contentEl.onscroll = () => {
            sidebarScrollTop = contentEl.scrollTop;
            
            // 滚动到顶部时，触发页面加载
            if (contentEl.scrollTop < 50 && !isLoadingMessages) {
                loadAllMessages();
            }
        };
    }

    /**
     * 加载所有历史消息（滚动页面到顶部触发懒加载）
     */
    async function loadAllMessages() {
        if (isLoadingMessages) return;
        isLoadingMessages = true;
        
        console.log('[豆包导航] 开始加载历史消息...');
        
        // 寻找聊天滚动容器，尝试多种可能的选择器
        const selectors = [
            '[class*="scrollable"]',
            '[class*="message-list"]',
            'main',
            '.flex-col'
        ];
        
        let scrollContainer = null;
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (el && el.scrollHeight > el.clientHeight) {
                scrollContainer = el;
                break;
            }
        }
        
        if (!scrollContainer) {
            console.warn('[豆包导航] 未找到滚动容器，跳过全量加载');
            isLoadingMessages = false;
            scanConversations(); // 即使没找到容器也尝试扫描当前可见的
            return;
        }
        
        console.log('[豆包导航] 找到滚动容器，滚动到顶部...');
        const originalScrollTop = scrollContainer.scrollTop;
        scrollContainer.scrollTop = 0;
        
        // 等待加载完成（增加等待时间到3秒，确保网络请求完成）
        await new Promise(resolve => setTimeout(resolve, 3000));
        
        console.log('[豆包导航] 等待结束，开始扫描...');
        scanConversations();
        
        // 恢复原滚动位置
        setTimeout(() => {
            scrollContainer.scrollTop = originalScrollTop;
            isLoadingMessages = false;
            console.log('[豆包导航] 历史消息加载完成，已恢复滚动位置');
        }, 500);
    }

    /**
     * HTML转义
     */
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * 更新对话计数
     */
    function updateCount(count) {
        const countEl = document.querySelector('.conversation-count');
        if (countEl) {
            countEl.textContent = `${count} 条对话`;
        }
    }

    /**
     * 显示侧边栏
     */
    function showSidebar() {
        const sidebar = document.getElementById('doubao-sidebar');
        const toggleBtn = document.getElementById('doubao-sidebar-toggle-btn');
        
        if (sidebar) {
            sidebar.classList.add('visible');
            sidebar.classList.remove('hidden');
        }
        
        if (toggleBtn) {
            toggleBtn.style.display = 'none';
        }
        
        sidebarVisible = true;
    }

    /**
     * 隐藏侧边栏
     */
    function hideSidebar() {
        const sidebar = document.getElementById('doubao-sidebar');
        const toggleBtn = document.getElementById('doubao-sidebar-toggle-btn');
        
        if (sidebar) {
            sidebar.classList.remove('visible');
            sidebar.classList.add('hidden');
        }
        
        if (toggleBtn) {
            toggleBtn.style.display = 'flex';
        }
        
        sidebarVisible = false;
    }

    // ==================== 事件处理 ====================
    
    /**
     * 绑定侧边栏事件
     */
    function bindSidebarEvents() {
        // 切换按钮
        const toggleBtn = document.getElementById('sidebar-toggle');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', hideSidebar);
        }

        // 搜索输入 - 阻止事件冒泡，不影响豆包自带搜索
        const searchInput = document.getElementById('sidebar-search-input');
        if (searchInput) {
            // 阻止事件冒泡到页面
            searchInput.addEventListener('keydown', (e) => {
                e.stopPropagation();
            });
            searchInput.addEventListener('keyup', (e) => {
                e.stopPropagation();
            });
            searchInput.addEventListener('click', (e) => {
                e.stopPropagation();
            });
            
            searchInput.addEventListener('input', debounce((e) => {
                e.stopPropagation();
                renderConversationList(e.target.value);
            }, 300));
        }
    }

    /**
     * 导航到指定对话
     */
    function navigateToConversation(id) {
        const conv = conversations.find(c => c.id === id);
        if (!conv || !conv.element) return;

        scrollToElement(conv.element);
        
        // 在侧边栏中高亮当前项
        document.querySelectorAll('.conversation-item').forEach(item => {
            item.classList.remove('active');
            if (item.getAttribute('data-id') === id) {
                item.classList.add('active');
            }
        });
    }

    // ==================== 对话捕获 ====================
    
    /**
     * 扫描并捕获对话
     */
    function scanConversations() {
        // 先检测URL是否变化
        checkUrlChange();
        
        const userMessages = findUserMessages();
        
        if (userMessages.length === 0) {
            return;
        }

        // 清空旧数据，重新构建
        const newConversations = [];
        
        userMessages.forEach((msgEl) => {
            const text = extractConversationText(msgEl);
            
            if (!text || text.length < 2) return;

            // 使用消息ID作为唯一标识去重
            const messageId = msgEl.getAttribute('data-message-id') || `msg-${Date.now()}`;
            
            // 检查是否已存在
            const exists = newConversations.some(conv => conv.messageId === messageId);
            if (exists) return;

            newConversations.push({
                id: generateId(),
                messageId: messageId,
                title: truncateText(text, CONFIG.MAX_TITLE_LENGTH),
                text: text,
                timestamp: Date.now(),
                element: msgEl,
                top: msgEl.getBoundingClientRect().top  // 记录视觉位置
            });
        });

        // 核心改进：按视觉位置排序（top值越小越靠上）
        newConversations.sort((a, b) => a.top - b.top);
        
        // 只有数量变化时才更新
        if (newConversations.length !== conversations.length) {
            conversations = newConversations;
            saveConversations();
            renderConversationList();
            console.log(`[豆包导航] 更新对话列表，当前共有 ${conversations.length} 条`);
        }
    }

    /**
     * 初始化DOM观察器
     */
    function initObserver() {
        // 观察整个文档变化
        observer = new MutationObserver(() => {
            // 检测 URL 变化（针对单页应用 SPA）
            const currentHref = window.location.href;
            if (currentHref !== currentUrl) {
                checkUrlChange();
            }
            
            scanConversations();
        });

        observer.observe(document.body, CONFIG.OBSERVE_CONFIG);
        
        // 额外监听 history API 变化（部分网站使用 pushState 切换路由）
        const originalPushState = history.pushState;
        history.pushState = function() {
            originalPushState.apply(this, arguments);
            checkUrlChange();
        };
        
        window.addEventListener('popstate', () => {
            checkUrlChange();
        });
    }

    // ==================== 初始化 ====================
    
    /**
     * 初始化扩展
     */
    async function init() {
        console.log('[豆包导航] 扩展加载中...');

        // 加载历史数据
        loadConversations();

        // 创建UI
        createSidebar();
        createToggleButton();

        // 渲染列表
        renderConversationList();

        // 核心：等待页面加载并滚动到顶部，确保获取所有消息
        await new Promise(resolve => setTimeout(resolve, 1500));
        await loadAllMessages();

        // 启动观察器
        initObserver();

        console.log('[豆包导航] 扩展加载完成');
    }

    // 页面加载完成后初始化
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
