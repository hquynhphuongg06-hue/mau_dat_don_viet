(() => {
  const cfg = window.APP_CONFIG || {};
  const ready = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT") &&
                cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");
  const sb = ready ? window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY) : null;
  const $ = id => document.getElementById(id);
  const money = n => new Intl.NumberFormat("vi-VN").format(Number(n)||0)+"đ";
  const fmtDate = s => s ? new Intl.DateTimeFormat("vi-VN").format(new Date(s+"T00:00:00")) : "—";
  const vietnamTimeZone = "Asia/Ho_Chi_Minh";
  const placedDate = new Intl.DateTimeFormat("sv-SE", {timeZone: vietnamTimeZone});
  const placedDateTime = new Intl.DateTimeFormat("vi-VN", {
    timeZone: vietnamTimeZone, dateStyle: "short", timeStyle: "short"
  });
  let orders = [];
  let detailOrderId;

  function message(id,text,type="") { const el=$(id); el.textContent=text; el.className="message "+type; }
  function escapeHtml(s="") { return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

  async function sessionCheck() {
    if (!sb) { message("loginMessage","Chưa cấu hình Supabase trong config.js.","error"); return; }
    const {data} = await sb.auth.getSession();
    if (data.session) showDashboard(); else { $("loginPanel").hidden=false; $("dashboard").hidden=true; }
  }
  function showDashboard() { message("ordersMessage", ""); $("loginPanel").hidden=true; $("dashboard").hidden=false; loadOrders(); }
  $("loginForm").addEventListener("submit",async e=>{
    e.preventDefault();
    if (!sb) return;
    message("loginMessage","Đang đăng nhập...");
    const {error}=await sb.auth.signInWithPassword({email:$("email").value,password:$("password").value});
    if(error) message("loginMessage","Đăng nhập không thành công. Kiểm tra email và mật khẩu.","error");
    else showDashboard();
  });
  $("logout").addEventListener("click",async()=>{await sb.auth.signOut(); $("dashboard").hidden=true; $("loginPanel").hidden=false;});
  async function loadOrders() {
    const {data,error}=await sb.from("orders").select("*").order("due_date",{ascending:true}).order("created_at",{ascending:true});
    if (error) {
      renderOrders();
      message("ordersMessage", "Không tải được đơn hàng: " + error.message, "error");
      return;
    }
    orders=data||[]; renderOrders();
  }
  function compareOrders(a, b) {
    const [field, direction] = $("sortOrders").value.split("-");
    const placed = Date.parse(a.created_at) - Date.parse(b.created_at);
    const difference = field === "due" ? a.due_date.localeCompare(b.due_date) : placed;
    return difference * (direction === "desc" ? -1 : 1) || placed;
  }

  function renderOrders() {
    const q=$("searchOrders").value.trim().toLocaleLowerCase("vi");
    const list=orders.filter(o=>o.customer_name.toLocaleLowerCase("vi").includes(q)).sort(compareOrders);
    $("ordersBody").innerHTML=list.length ? list.map(o=>`
      <tr>
        <td><strong>${escapeHtml(o.customer_name)}</strong>${o.confirmed ? "" : '<span class="order-new">Mới</span>'}<small>${placedDateTime.format(new Date(o.created_at))}</small></td>
        <td>${escapeHtml(o.main_text || drawingLabels[o.drawing_tier] || "—")}${o.sub_text?`<small>Phụ: ${escapeHtml(o.sub_text)}</small>`:""}</td>
        <td>${fmtDate(o.due_date)}</td>
        <td><strong>${money(o.total_price)}</strong></td>
        <td><label class="check-wrap"><input type="checkbox" data-complete="${o.id}" ${o.completed?"checked":""}><span>${o.completed?"Đã xong":"Chưa xong"}</span></label></td>
        <td><div class="order-actions">${o.confirmed ? "" : `<button type="button" class="detail-button order-confirm" data-confirm="${o.id}">Xác nhận đơn</button>`}<button class="detail-button" data-detail="${o.id}">Chi tiết</button><button class="detail-button delete-order" data-delete="${o.id}">Xóa đơn</button></div></td>
      </tr>`).join("") : `<tr><td colspan="6" class="empty-cell">Chưa có đơn hàng phù hợp.</td></tr>`;
    $("statOrders").textContent=orders.length;
    $("statExpected").textContent=money(orders.reduce((s,o)=>s+Number(o.total_price||0),0));
    $("statRevenue").textContent=money(orders.filter(o=>o.completed).reduce((s,o)=>s+Number(o.total_price||0),0));
    $("statPending").textContent=orders.filter(o=>!o.completed).length;
  }
  $("searchOrders").addEventListener("input",renderOrders);
  $("sortOrders").addEventListener("change",renderOrders);
  $("ordersBody").addEventListener("change",async e=>{
    const id=e.target.dataset.complete;if(!id)return;
    const {error}=await sb.from("orders").update({completed:e.target.checked}).eq("id",id);
    if(error){message("ordersMessage","Không cập nhật được trạng thái: "+error.message,"error");e.target.checked=!e.target.checked;}
    else {message("ordersMessage","Đã cập nhật trạng thái đơn hàng.","success");await loadOrders();}
  });
  $("ordersBody").addEventListener("click", async event => {
    const button = event.target.closest("[data-confirm]");
    if (!button || button.disabled) return;
    button.disabled = true;
    try {
      const {data, error} = await sb.from("orders").update({confirmed: true})
        .eq("id", button.dataset.confirm).select("*").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Không tìm thấy đơn hoặc tài khoản thiếu quyền xác nhận.");
      orders = orders.map(item => item.id === data.id ? data : item);
      renderOrders();
      message("ordersMessage", "Đã xác nhận đơn.", "success");
    } catch (error) {
      message("ordersMessage", "Không xác nhận được đơn: " + error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
  $("ordersBody").addEventListener("click", async event => {
    const button = event.target.closest("[data-delete]");
    if (!button || button.disabled) return;
    const order = orders.find(item => item.id === button.dataset.delete);
    if (!order || !window.confirm(`Xóa đơn của ${order.customer_name}? Thao tác này không thể hoàn tác.`)) return;
    button.disabled = true;
    try {
      const {data, error} = await sb.from("orders").delete().eq("id", order.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) {
        await loadOrders();
        message("ordersMessage", "Đơn đã được xóa trước đó hoặc tài khoản thiếu quyền xóa.", "error");
        return;
      }
      orders = orders.filter(item => item.id !== order.id);
      renderOrders();
      message("ordersMessage", "Đã xóa đơn hàng.", "success");
    } catch (error) {
      message("ordersMessage", "Không xóa được đơn: " + error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
  const inkColors = ["Đen", "Đỏ", "Vàng", "Tím", "Xanh lá", "Xanh biển", "Xám", "Hồng", "Bạc kim", "Cam", "Trắng", "Nâu"];
  const paperColors = ["Trắng", "Đen", "Nâu", "Đỏ", "Xanh lá", "Hồng", "Xanh biển"];
  const editFields = {
    customer_name: "editCustomerName",
    main_text: "editMainText",
    sub_text: "editSubText",
    ink_color: "editInkColor",
    paper_color: "editPaperColor",
    notes: "editNotes",
    lettering_style: "editLetteringStyle",
    mix_custom: "editMixCustom"
  };

  const drawingLabels = {simple: "Hình đơn giản", character: "Nhân vật", complex: "Hình phức tạp"};
  const styleName = order => order.lettering_style === "copperplate" ? "Copperplate (mềm)" : "Gothic";
  $("adminInkColors").replaceChildren(...inkColors.map(color => new Option(color, color)));
  $("adminPaperColors").replaceChildren(...paperColors.map(color => new Option(color, color)));

  function renderMixEditor(mixColor) {
    const selected = mixColor === "Không mix màu" ? [] : mixColor.split(", ");
    const colors = [...new Set([...inkColors, ...selected])];
    const choices = colors.map(color => {
      const label = document.createElement("label");
      label.className = "mix-choice";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = color;
      checkbox.checked = selected.includes(color);
      label.append(checkbox, color === "gradient" ? "Chuyển màu đậm nhạt (đơn cũ)" : color);
      return label;
    });
    $("editMixColors").replaceChildren(...choices);
  }

  function renderDetails(o) {
    Object.entries(editFields).forEach(([key, id]) => { $(id).value = o[key] ?? ""; });
    $("editDrawingTier").value = o.drawing_tier ?? "";
    renderMixEditor(o.mix_color);
    $("editTrim").checked = o.trim;
    $("editExclusiveBackground").checked = Boolean(o.exclusive_background);
    $("editCompleted").checked = o.completed;
    $("editCreatedDate").value = placedDate.format(new Date(o.created_at));
    $("editDueDate").value = o.due_date;
    const rows=[
      ["Tên khách hàng",o.customer_name],["Text chính",o.main_text || "—"],["Kiểu chữ",styleName(o)],["Vẽ theo yêu cầu",drawingLabels[o.drawing_tier] || "Không"],["Text phụ",o.sub_text||"Không có"],
      ["Màu mực",o.ink_color],["Mix màu",o.mix_color],["Mix màu khác",o.mix_custom || "—"],["Tỉa thêm",o.trim?"Có":"Không"],["Độc quyền background",o.exclusive_background?"Có":"Không"],
      ["Màu giấy",o.paper_color],["Ngày đặt",placedDateTime.format(new Date(o.created_at))],
      ["Ngày hoàn",fmtDate(o.due_date)],["Lưu ý",o.notes||"Không có"],["Tổng tiền",money(o.total_price)],
      ["Xác nhận",o.confirmed?"Đã xác nhận":"Mới"],["Trạng thái",o.completed?"Đã hoàn thành":"Chưa hoàn thành"]
    ];
    $("detailContent").innerHTML=rows.map(([k,v])=>`<div class="detail-row"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join("");
  }

  $("ordersBody").addEventListener("click", event => {
    const id = event.target.dataset.detail;
    const order = orders.find(item => item.id === id);
    if (!order) return;
    detailOrderId = id;
    renderDetails(order);
    $("editPriceDifference").hidden = true;
    message("editOrderMessage", "");
    $("detailDialog").showModal();
  });

  $("editOrder").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("saveOrder");
    const order = orders.find(item => item.id === detailOrderId);
    if (!order || button.disabled) return;

    const next = Object.fromEntries(Object.entries(editFields).map(([key, id]) => [key, $(id).value.trim()]));
    next.drawing_tier = $("editDrawingTier").value || null;
    if (!next.customer_name || (!next.main_text && !next.drawing_tier)) {
      message("editOrderMessage", "Vui lòng nhập tên khách hàng và text chính hoặc mức vẽ.", "error");
      return;
    }
    const mixColors = [...$("editMixColors").querySelectorAll("input:checked")].map(input => input.value);
    if (mixColors.includes("gradient") && mixColors.length > 1) {
      message("editOrderMessage", "Bỏ chọn chuyển màu đậm nhạt nếu muốn đổi sang các màu mix mới.", "error");
      return;
    }
    const originalMix = order.mix_color === "Không mix màu" ? [] : order.mix_color.split(", ");
    next.mix_color = originalMix.length === mixColors.length && originalMix.every(color => mixColors.includes(color))
      ? order.mix_color
      : mixColors.join(", ") || "Không mix màu";
    next.trim = $("editTrim").checked;
    next.exclusive_background = $("editExclusiveBackground").checked;
    next.completed = $("editCompleted").checked;

    const placed = $("editCreatedDate").value;
    const due = $("editDueDate").value;
    if (!placed || !due || due < placed) {
      message("editOrderMessage", "Ngày hoàn phải từ ngày đặt trở đi.", "error");
      return;
    }
    const oldDate = placedDate.format(new Date(order.created_at));
    const changes = Object.fromEntries(Object.entries(next)
      .filter(([key, value]) => value !== (order[key] ?? (value === null ? null : ""))));
    if (placed !== oldDate) {
      const dayShift = Date.parse(placed) - Date.parse(oldDate);
      changes.created_at = new Date(Date.parse(order.created_at) + dayShift).toISOString();
    }
    if (due !== order.due_date) changes.due_date = due;
    if (!Object.keys(changes).length) {
      message("editOrderMessage", "Chưa có thay đổi.");
      return;
    }

    $("editPriceDifference").hidden = true;
    button.disabled = true;
    try {
      const {data, error} = await sb.from("orders").update(changes)
        .eq("id", order.id).eq("total_price", order.total_price).select("*").maybeSingle();
      if (error) throw error;
      if (!data) {
        await loadOrders();
        throw new Error("Đơn đã thay đổi, bị xóa hoặc tài khoản thiếu quyền sửa. Mở lại chi tiết để kiểm tra.");
      }
      orders = orders.map(item => item.id === order.id ? data : item);
      renderOrders();
      if (detailOrderId === order.id) {
        renderDetails(data);
        const diff = $("editPriceDifference");
        diff.textContent = describePriceChange(order.total_price, data.total_price);
        diff.hidden = false;
        message("editOrderMessage", "Đã lưu đơn hàng.", "success");
      }
    } catch (error) {
      if (detailOrderId === order.id) message("editOrderMessage",  "Không lưu được đơn: " + error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
  $("closeDialog").addEventListener("click",()=>$("detailDialog").close());

  function describePriceChange(oldPrice, newPrice) {
    const delta = Number(newPrice) - Number(oldPrice);
    const difference = delta > 0 ? `Thu thêm ${money(delta)}`
      : delta < 0 ? `Giảm ${money(-delta)}` : "Không chênh lệch";
    return `Giá trước: ${money(oldPrice)} · Giá sau: ${money(newPrice)} · ${difference}.`;
  }

  function csvCell(v){return '"'+String(v??"").replace(/"/g,'""')+'"';}
  $("exportCsv").addEventListener("click",()=>{
    const headers=["Mã đơn","Tên khách hàng","Text chính","Text phụ","Kiểu chữ","Vẽ theo yêu cầu","Màu mực","Mix màu","Mix màu khác","Tỉa","Độc quyền background","Màu giấy","Ngày đặt","Ngày hoàn","Lưu ý","Tổng tiền (VND)","Hoàn thành"];
    const rows=orders.map(o=>[o.id,o.customer_name,o.main_text,o.sub_text,styleName(o),drawingLabels[o.drawing_tier] || "",o.ink_color,o.mix_color,o.mix_custom,o.trim?"Có":"Không",o.exclusive_background?"Có":"Không",o.paper_color,o.created_at,o.due_date,o.notes,o.total_price,o.completed?"Có":"Không"]);
    const csv="\uFEFF"+[headers,...rows].map(r=>r.map(csvCell).join(",")).join("\r\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8;"}),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="danh-sach-don-hang.csv";a.click();URL.revokeObjectURL(url);
  });
  sessionCheck();
})();
