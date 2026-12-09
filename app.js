(() => {
  const cfg = window.APP_CONFIG || {};
  const ready = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT") &&
                cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");
  const supabase = ready && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const paper = ["Trắng","Đen","Nâu","Đỏ","Xanh lá","Hồng","Xanh biển"];
  const $ = id => document.getElementById(id);
  const money = n => new Intl.NumberFormat("vi-VN").format(n) + "đ";
  const vietnamTimeZone = "Asia/Ho_Chi_Minh";
  const isoDate = new Intl.DateTimeFormat("sv-SE", {timeZone: vietnamTimeZone});
  const todayISO = () => isoDate.format(new Date());
  const localDate = d => new Intl.DateTimeFormat("vi-VN", {
    timeZone: vietnamTimeZone, day: "2-digit", month: "2-digit", year: "numeric"
  }).format(d);
  const form = $("orderForm");
  const firstOrder = $("firstOrder");
  const items = $("orderItems");
  const coupleMode = $("coupleMode");
  const addOrder = $("addOrder");
  const template = firstOrder.cloneNode(true);
  let nextOrderId = 1;
  const customerName = $("customerName");
  const historyKey = "pink-order-history:" + location.pathname.replace(/index\.html$/, "");
  const orderFields = [];

  function setupOrder(container, suffix = "") {
    const field = id => container.querySelector("#" + id + suffix);
    const mixInputs = [...field("mixOptions").querySelectorAll("input")];
    const fill = (id, values) => {
      field(id).replaceChildren(...values.map(value => new Option(value, value)));
    };
    fill("inkColor", mixInputs.map(input => input.value));
    fill("paperColor", paper);
    const selectedMix = () => mixInputs.filter(input => input.checked).map(input => input.value);
    const noMix = field("noMix");
    field("mixColors").addEventListener("change", event => {
      if (event.target === noMix && noMix.checked) {
        mixInputs.forEach(input => { input.checked = false; });
      }
      noMix.checked = selectedMix().length === 0;
    });
    field("orderDate").value = localDate(new Date());
    field("dueDate").min = todayISO();
    orderFields.push({container, field, selectedMix});
  }

  function appendOrder() {
    const suffix = "-order-" + ++nextOrderId;
    const container = template.cloneNode(true);
    container.querySelectorAll("[id]").forEach(element => { element.id += suffix; });
    container.id += suffix;
    items.append(container);
    setupOrder(container, suffix);
    return orderFields.at(-1);
  }

  function updateOrderLayout() {
    const couple = coupleMode.checked;
    $("coupleHint").textContent = couple
      ? "Bạn có thể chọn chữ, màu và ngày hoàn riêng cho từng bản art trong cặp."
      : "Chọn mục này nếu muốn đặt hai bản art đi cùng nhau.";
    $("combinedTotal").hidden = orderFields.length === 1;
    orderFields.forEach(({container}, index) => {
      const inPair = couple && index < 2;
      const title = inPair ? `Art đôi · Bản ${index + 1}` : `Bản art ${index + 1}`;
      container.querySelector(".order-item-title").textContent = title;
      const remove = container.querySelector(".remove-order");
      remove.hidden = index === 0 || inPair;
      remove.setAttribute("aria-label", `Bỏ bản art ${index + 1}`);
      container.classList.toggle("pair-start", inPair && index === 0);
      container.classList.toggle("pair-end", inPair && index === 1);
    });
    refreshPrices();
  }

  setupOrder(firstOrder);

  coupleMode.addEventListener("change", () => {
    if (coupleMode.checked && orderFields.length === 1) appendOrder();
    updateOrderLayout();
  });

  addOrder.addEventListener("click", () => {
    const added = appendOrder();
    updateOrderLayout();
    added.field("mainText").focus();
  });

  items.addEventListener("click", event => {
    const remove = event.target.closest(".remove-order");
    if (!remove || remove.hidden || $("submitButton").disabled) return;
    const index = orderFields.findIndex(order => order.container === remove.closest(".order-item"));
    if (index < 1) return;
    const [removed] = orderFields.splice(index, 1);
    removed.container.remove();
    updateOrderLayout();
    addOrder.focus();
  });

  function countCharacters(text) {
    return Array.from(text.trim().normalize("NFC")).length;
  }

  function countWords(text) {
    const trimmed = text.trim();
    return trimmed ? trimmed.split(/\s+/u).length : 0;
  }

  function mainTextPrice(text) {
    const words = countWords(text);
    if (words === 0) return 0;
    if (words > 4) return null;
    if (words > 1) return 20000 + words * 5000;
    const characters = countCharacters(text);
    return characters <= 3 ? 13000 : 18000 + Math.max(0, characters - 6) * 800;
  }

  function rushFee(dueISO, now = new Date()) {
    if (!dueISO) return null;
    const dayDiff = (Date.parse(dueISO) - Date.parse(isoDate.format(now))) / 86400000;
    if (dayDiff < 0) return {fee: null, label: "Ngày hoàn không hợp lệ"};
    if (dayDiff > 0) {
      const fees = [0, 20000, 17000, 14000, 10000, 7000, 5000];
      return {fee: fees[dayDiff] ?? 0, label: `Còn ${dayDiff} ngày`};
    }

    const deadline = Date.parse(dueISO + "T00:00:00+07:00") + 86400000;
    const hours = (deadline - now.getTime()) / 3600000;
    if (hours > 18) return {fee: 23000, label: "Trong ngày · còn trên 18 giờ"};
    if (hours > 12) return {fee: 25000, label: "Trong ngày · còn trên 12 đến 18 giờ"};
    if (hours > 10) return {fee: 27000, label: "Trong ngày · còn trên 10 đến 12 giờ"};
    if (hours > 6) return {fee: 30000, label: "Trong ngày · còn trên 6 đến 10 giờ"};
    if (hours > 4) return {fee: 33000, label: "Trong ngày · còn trên 4 đến 6 giờ"};
    return {fee: 35000, label: "Trong ngày · còn tối đa 4 giờ"};
  }
  function calculate({field, selectedMix}) {
    const text = field("mainText").value;
    const base = mainTextPrice(text);
    const mix = selectedMix().length * 5000;
    const trim = field("trim").value === "yes" ? 7000 : 0;
    const exclusive = field("exclusiveBackground").checked ? 15000 : 0;
    const rush = rushFee(field("dueDate").value);
    field("textUnits").textContent = countWords(text) === 1
      ? `${countCharacters(text)} ký tự`
      : `${countWords(text)} chữ`;
    field("mainPrice").textContent = base === null ? "Liên hệ báo giá" : money(base);
    field("mixPrice").textContent = money(mix);
    field("trimPrice").textContent = money(trim);
    field("exclusivePrice").textContent = money(exclusive);
    field("rushPrice").textContent = rush && rush.fee !== null ? money(rush.fee) : "—";
    const total = base === null || rush?.fee == null ? null : base + mix + trim + exclusive + rush.fee;
    field("totalPrice").textContent = base === null ? "Liên hệ báo giá" : total === null ? "Chọn ngày hoàn" : money(total);
    field("timeNote").textContent = !rush ? "Chọn ngày hoàn để xem thời gian còn lại và phụ phí." :
      rush.fee === null ? rush.label : `${rush.label} · Phụ phí ${money(rush.fee)}.`;
    return total;
  }

  function refreshPrices() {
    const prices = orderFields.map(calculate);
    $("combinedPrice").textContent = orderFields.some(({field}) => countWords(field("mainText").value) > 4)
      ? "Liên hệ báo giá"
      : prices.includes(null)
      ? "Chọn ngày hoàn"
      : money(prices.reduce((total, price) => total + price, 0));
    return prices;
  }

  form.addEventListener("input", refreshPrices);
  form.addEventListener("change", refreshPrices);
  updateOrderLayout();

  function readHistory() {
    try {
      const data = JSON.parse(localStorage.getItem(historyKey) || "[]");
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  const historyPlacedDate = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric"
  });

  function historyHeading(entry) {
    const placed = historyPlacedDate.format(new Date(entry.created_at || entry.sent_at));
    const due = entry.due_date.split("-").reverse().join("/");
    return `Mã ${orderCode(entry.id)} · ${entry.main_text} · ${money(entry.total_price)} · Ngày đặt ${placed} · Ngày hoàn ${due}`;
  }

  function renderHistory(entries) {
    const container = $("historyEntries");
    container.replaceChildren();
    if (!entries.length) {
      container.textContent = "Chưa có đơn nào lưu trên trình duyệt này.";
      return;
    }
    const [field, direction] = $("sortHistory").value.split("-");
    const sorted = [...entries].sort((a, b) => {
      const placed = Date.parse(a.created_at || a.sent_at) - Date.parse(b.created_at || b.sent_at);
      const difference = field === "due" ? a.due_date.localeCompare(b.due_date) : placed;
      return difference * (direction === "desc" ? -1 : 1);
    });
    for (const entry of sorted) {
      const item = document.createElement("details");
      const heading = document.createElement("summary");
      heading.textContent = historyHeading(entry);
      const info = document.createElement("dl");
      const formatDate = date => date.split("-").reverse().join("/");
      const formatPlaced = timestamp => new Date(timestamp).toLocaleString("vi-VN", {timeZone: "Asia/Ho_Chi_Minh"});
      const values = {};
      for (const [label, value] of [
        ["Ngày đặt", formatPlaced(entry.created_at || entry.sent_at)],
        ["Tên khách", entry.customer_name], ["Chữ phụ", entry.sub_text || "—"],
        ["Ngày hoàn", formatDate(entry.due_date)],
        ["Màu mực", entry.ink_color], ["Mix màu", entry.mix_color],
        ["Tỉa", entry.trim ? "Có" : "Không"], ["Độc quyền background", entry.exclusive_background ? "Có" : "Không"], ["Màu giấy", entry.paper_color],
        ["Ghi chú", entry.notes || "—"], ["Trạng thái", ""]
      ]) {
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = label;
        description.textContent = value;
        values[label] = description;
        info.append(term, description);
      }
      const status = values["Trạng thái"];
      status.textContent = "Đã gửi";
      item.addEventListener("toggle", async () => {
        if (!item.open || !supabase || status.dataset.loading) return;
        status.dataset.loading = "true";
        status.textContent = "Đang cập nhật…";
        try {
          const {data, error} = await supabase.rpc("get_order_details_v2", {receipt_id: entry.id}).maybeSingle();
          if (error) throw error;
          if (!data) {
            status.textContent = "Đơn không còn trên hệ thống.";
            return;
          }
          Object.assign(entry, data);
          heading.textContent = historyHeading(entry);
          values["Ngày đặt"].textContent = formatPlaced(entry.created_at);
          values["Ngày hoàn"].textContent = formatDate(entry.due_date);
          values["Tên khách"].textContent = entry.customer_name;
          values["Chữ phụ"].textContent = entry.sub_text || "—";
          values["Màu mực"].textContent = entry.ink_color;
          values["Mix màu"].textContent = entry.mix_color;
          values["Tỉa"].textContent = entry.trim ? "Có" : "Không";
          values["Độc quyền background"].textContent = entry.exclusive_background ? "Có" : "Không";
          values["Màu giấy"].textContent = entry.paper_color;
          values["Ghi chú"].textContent = entry.notes || "—";
          status.textContent = data.completed ? "Đã hoàn thành" : "Chưa hoàn thành";
        } catch {
          status.textContent = "Đã gửi · chưa tải được thông tin mới.";
        } finally {
          delete status.dataset.loading;
        }
      });
      item.append(heading, info);
      container.append(item);
    }
  }

  function orderCode(id) {
    return String(id).slice(0, 8).toUpperCase();
  }

  let history = readHistory();
  renderHistory(history);
  $("sortHistory").addEventListener("change", () => renderHistory(history));
  window.addEventListener("storage", event => {
    if (event.key === historyKey || event.key === null) {
      history = readHistory();
      renderHistory(history);
    }
  });

  $("copyAccount").addEventListener("click", async () => {
    const account = $("accountNumber");
    const status = $("copyStatus");
    try {
      await navigator.clipboard.writeText(account.value);
      status.textContent = "Đã sao chép số tài khoản.";
      return;
    } catch {
      account.focus();
      account.select();
      account.setSelectionRange(0, account.value.length);
    }

    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      // Keep the account number selected for manual copying.
    }
    if (copied) $("copyAccount").focus();
    status.textContent = copied
      ? "Đã sao chép số tài khoản."
      : "Đã chọn số tài khoản. Nhấn Ctrl+C hoặc chạm giữ và chọn Sao chép.";
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const msg = $("formMessage");
    const button = $("submitButton");
    if (button.disabled) return;
    msg.className = "message error";
    msg.textContent = "";
    if (!supabase) {
      msg.textContent = "Website chưa được kết nối Supabase. Chủ shop cần hoàn tất cấu hình trong file config.js.";
      return;
    }
    if (orderFields.some(({field}) => countWords(field("mainText").value) > 4)) {
      msg.textContent = "Text chính từ 5 chữ trở lên cần liên hệ shop để báo giá trước.";
      return;
    }
    if (refreshPrices().includes(null)) {
      msg.textContent = "Vui lòng chọn ngày hoàn hợp lệ cho từng đơn.";
      return;
    }
    const notes = $("notes").value.trim();
    const payloads = orderFields.map(({field, selectedMix}) => ({
      customer_name: customerName.value.trim(),
      main_text: field("mainText").value.trim(),
      sub_text: field("subText").value.trim(),
      ink_color: field("inkColor").value,
      mix_color: selectedMix().join(", ") || "Không mix màu",
      trim: field("trim").value === "yes",
      exclusive_background: field("exclusiveBackground").checked,
      paper_color: field("paperColor").value,
      due_date: field("dueDate").value,
      notes
    }));
    if (payloads.some(order => !order.customer_name || countCharacters(order.main_text) === 0)) {
      msg.textContent = "Vui lòng nhập tên liên hệ và ít nhất một ký tự ở phần text chính của mỗi bản art.";
      return;
    }

    button.disabled = true;
    $("addOrder").disabled = true;
    coupleMode.disabled = true;
    button.textContent = "Đang gửi đơn đặt art…";
    try {
      let receipts;
      if (payloads.length === 1) {
        const {data, error} = await supabase.rpc("submit_order", {order_details: payloads[0]}).single();
        if (error) throw error;
        receipts = [data];
      } else {
        const {data, error} = await supabase.rpc("submit_orders", {order_details: payloads});
        if (error) throw error;
        receipts = data;
      }

      const sentAt = new Date().toISOString();
      const entries = receipts.map((receipt, index) => ({
        ...payloads[index], ...receipt, sent_at: sentAt
      }));
      const total = entries.reduce((sum, entry) => sum + Number(entry.total_price), 0);
      msg.className = "message success";
      msg.textContent = `Đã gửi yêu cầu cho ${entries.length} bản art. Mã đơn: ${entries.map(entry => orderCode(entry.id)).join(", ")}. Tổng tiền: ${money(total)}.`;
      const savedHistory = readHistory();
      const savedIds = new Set(savedHistory.map(entry => entry.id));
      history = [...entries, ...savedHistory, ...history.filter(entry => !savedIds.has(entry.id))];
      try {
        localStorage.setItem(historyKey, JSON.stringify(history));
      } catch {
        msg.textContent += " Trình duyệt không lưu được lịch sử. Hãy ghi lại mã đơn.";
      }
      renderHistory(history);
      form.reset();
      orderFields.splice(1).forEach(order => order.container.remove());
      $("orderDate").value = localDate(new Date());
      $("dueDate").min = todayISO();
      updateOrderLayout();
    } catch (error) {
      msg.className = "message error";
      msg.textContent = "Chưa nhận được xác nhận gửi đơn. (" + error.message + ")";
    } finally {
      button.disabled = false;
      $("addOrder").disabled = false;
      coupleMode.disabled = false;
      button.textContent = "Gửi đơn đặt art";
    }
  });
})();
