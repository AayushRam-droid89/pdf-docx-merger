// Application Logic - PDF & Document Merger

(function() {
    // State Variables
    let filesQueue = [];
    let isProcessing = false;
    let mergedBlob = null;
    let mergedFileName = '';

    // CDN Library Links
    const LIBRARIES = {
        pdfLib: {
            url: 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js',
            global: 'PDFLib'
        },
        jszip: {
            url: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
            global: 'JSZip'
        },
        docxPreview: {
            url: 'https://cdn.jsdelivr.net/npm/docx-preview@0.1.15/dist/docx-preview.min.js',
            global: 'docx'
        },
        html2canvas: {
            url: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
            global: 'html2canvas'
        },
        jspdf: {
            url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
            global: 'jspdf'
        },
        mammoth: {
            url: 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js',
            global: 'mammoth'
        },
        htmlDocx: {
            url: 'https://cdn.jsdelivr.net/npm/html-docx-js-typescript@0.1.5/dist/html-docx.js',
            global: 'htmlDocx'
        }
    };

    // DOM Elements
    const themeToggle = document.getElementById('theme-toggle');
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('file-input');
    const queueEmpty = document.getElementById('queue-empty');
    const queueList = document.getElementById('queue-list');
    const queueFooter = document.getElementById('queue-footer');
    const clearAllBtn = document.getElementById('clear-all');
    const fileCountSpan = document.getElementById('file-count');
    const totalSizeSpan = document.getElementById('total-size');
    const estSizeSpan = document.getElementById('est-size');
    const btnMerge = document.getElementById('btn-merge');
    const mergeDisabledHelp = document.getElementById('merge-disabled-help');
    
    const formatPdfInput = document.querySelector('input[name="output-format"][value="pdf"]');
    const formatDocxInput = document.querySelector('input[name="output-format"][value="docx"]');
    const docxContainer = document.getElementById('format-docx-container');
    const docxWarning = document.getElementById('docx-format-warning');
    
    const progressCard = document.getElementById('progress-card');
    const progressStatus = document.getElementById('progress-status');
    const progressBar = document.getElementById('progress-bar');
    const progressLog = document.getElementById('progress-log');
    
    const resultCard = document.getElementById('result-card');
    const resultFileSize = document.getElementById('result-file-size');
    const resultPartsCount = document.getElementById('result-parts-count');
    const btnDownload = document.getElementById('btn-download');
    
    const errorCard = document.getElementById('error-card');
    const errorMessageText = document.getElementById('error-message-text');
    
    const duplicateWarning = document.getElementById('duplicate-warning');
    const duplicateWarningText = document.getElementById('duplicate-warning-text');
    const btnCloseDuplicate = document.getElementById('btn-close-duplicate-warning');

    // Drag-and-drop sorting state variables
    let dragSourceEl = null;

    // --- 1. Theme Manager ---
    function initTheme() {
        const savedTheme = localStorage.getItem('theme');
        if (savedTheme) {
            document.documentElement.setAttribute('data-theme', savedTheme);
        } else {
            const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            document.documentElement.setAttribute('data-theme', systemPrefersDark ? 'dark' : 'light');
        }
    }

    themeToggle.addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
    });

    // --- 2. Lazy Script Loader ---
    function lazyLoadScript(libKey) {
        const lib = LIBRARIES[libKey];
        return new Promise((resolve, reject) => {
            // Check if already loaded globally
            if (window[lib.global] || (libKey === 'jspdf' && window.jspdf)) {
                resolve();
                return;
            }

            const script = document.createElement('script');
            script.src = lib.url;
            script.async = true;
            script.onload = () => {
                log(`Loaded dependency: ${libKey}`);
                resolve();
            };
            script.onerror = () => {
                reject(new Error(`Failed to load library: ${lib.url}`));
            };
            document.head.appendChild(script);
        });
    }

    // --- 3. Drag and Drop Uploads ---
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (isProcessing) return;
        dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('drag-over');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('drag-over');
        if (isProcessing) return;
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleUploadedFiles(e.dataTransfer.files);
        }
    });

    dropzone.addEventListener('click', () => {
        if (isProcessing) return;
        fileInput.click();
    });

    dropzone.addEventListener('keydown', (e) => {
        if (isProcessing) return;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInput.click();
        }
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
            handleUploadedFiles(e.target.files);
        }
    });

    // Close Warning Button
    if (btnCloseDuplicate) {
        btnCloseDuplicate.addEventListener('click', () => {
            duplicateWarning.classList.add('hidden');
        });
    }

    // --- 4. File Queue Management ---
    function handleUploadedFiles(fileList) {
        let duplicateCount = 0;
        let invalidCount = 0;
        let duplicateNames = [];

        for (let i = 0; i < fileList.length; i++) {
            const file = fileList[i];
            const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();

            // Validation
            if (ext !== '.pdf' && ext !== '.docx') {
                invalidCount++;
                continue;
            }

            // Duplicate Detection (Same Name and Size)
            const isDuplicate = filesQueue.some(item => item.name === file.name && item.size === file.size);
            if (isDuplicate) {
                duplicateCount++;
                duplicateNames.push(file.name);
            }

            // Add to queue
            filesQueue.push({
                id: Math.random().toString(36).substring(2, 9),
                name: file.name,
                size: file.size,
                type: ext === '.pdf' ? 'pdf' : 'docx',
                file: file,
                isDuplicate: isDuplicate
            });
        }

        // Show warnings
        if (invalidCount > 0) {
            showToast(`Skipped ${invalidCount} unsupported files. Only .pdf and .docx are supported.`);
        } else if (duplicateCount > 0) {
            showToast(`Warning: Added ${duplicateCount} duplicate file(s): ${duplicateNames.join(', ')}`);
        }

        // Reset inputs
        fileInput.value = '';

        // UI refresh
        renderQueue();
        updateStats();
    }

    function removeFile(id) {
        filesQueue = filesQueue.filter(item => item.id !== id);
        renderQueue();
        updateStats();
        resetResults();
    }

    function moveUp(index) {
        if (index > 0) {
            const temp = filesQueue[index];
            filesQueue[index] = filesQueue[index - 1];
            filesQueue[index - 1] = temp;
            renderQueue();
            updateStats();
            resetResults();
        }
    }

    function moveDown(index) {
        if (index < filesQueue.length - 1) {
            const temp = filesQueue[index];
            filesQueue[index] = filesQueue[index + 1];
            filesQueue[index + 1] = temp;
            renderQueue();
            updateStats();
            resetResults();
        }
    }

    function clearAll() {
        filesQueue = [];
        renderQueue();
        updateStats();
        resetResults();
    }

    clearAllBtn.addEventListener('click', clearAll);

    // --- 5. Queue Rendering & Drag-to-Reorder ---
    function renderQueue() {
        if (filesQueue.length === 0) {
            queueEmpty.classList.remove('hidden');
            queueList.classList.add('hidden');
            queueFooter.classList.add('hidden');
            return;
        }

        queueEmpty.classList.add('hidden');
        queueList.classList.remove('hidden');
        queueFooter.classList.remove('hidden');

        queueList.innerHTML = '';

        filesQueue.forEach((item, index) => {
            const queueItem = document.createElement('div');
            queueItem.className = 'queue-item';
            queueItem.draggable = true;
            queueItem.dataset.id = item.id;
            queueItem.dataset.index = index;

            // Mark duplicates visually if needed
            if (item.isDuplicate) {
                queueItem.style.borderLeft = '3px solid var(--warning)';
            }

            // Left side handle + position tag
            queueItem.innerHTML = `
                <div class="drag-handle" aria-label="Drag handle to reorder" title="Drag to reorder">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="9" cy="5" r="1"></circle>
                        <circle cx="9" cy="12" r="1"></circle>
                        <circle cx="9" cy="19" r="1"></circle>
                        <circle cx="15" cy="5" r="1"></circle>
                        <circle cx="15" cy="12" r="1"></circle>
                        <circle cx="15" cy="19" r="1"></circle>
                    </svg>
                </div>
                <div class="item-position">${index + 1}</div>
                <div class="item-info">
                    <div class="item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
                    <div class="item-stats">
                        <span class="type-tag ${item.type}">${item.type}</span>
                        <span>${formatBytes(item.size)}</span>
                    </div>
                </div>
                <div class="item-reorder-buttons">
                    <button class="btn-reorder btn-move-up" aria-label="Move item up" title="Move Up" ${index === 0 ? 'disabled' : ''}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="18 15 12 9 6 15"></polyline>
                        </svg>
                    </button>
                    <button class="btn-reorder btn-move-down" aria-label="Move item down" title="Move Down" ${index === filesQueue.length - 1 ? 'disabled' : ''}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="6 9 12 15 18 9"></polyline>
                        </svg>
                    </button>
                </div>
                <button class="btn-remove" aria-label="Remove item" title="Delete">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                </button>
            `;

            // Event Listeners for actions
            queueItem.querySelector('.btn-remove').addEventListener('click', () => removeFile(item.id));
            
            const upBtn = queueItem.querySelector('.btn-move-up');
            if (upBtn) upBtn.addEventListener('click', () => moveUp(index));
            
            const downBtn = queueItem.querySelector('.btn-move-down');
            if (downBtn) downBtn.addEventListener('click', () => moveDown(index));

            // Drag events
            queueItem.addEventListener('dragstart', handleDragStart);
            queueItem.addEventListener('dragover', handleDragOver);
            queueItem.addEventListener('dragenter', handleDragEnter);
            queueItem.addEventListener('dragleave', handleDragLeave);
            queueItem.addEventListener('drop', handleDrop);
            queueItem.addEventListener('dragend', handleDragEnd);

            queueList.appendChild(queueItem);
        });
    }

    // --- HTML5 Drag and Drop Handlers ---
    function handleDragStart(e) {
        this.classList.add('dragging');
        dragSourceEl = this;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', this.dataset.index);
    }

    function handleDragOver(e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        return false;
    }

    function handleDragEnter() {
        this.classList.add('drag-over-item');
    }

    function handleDragLeave() {
        this.classList.remove('drag-over-item');
    }

    function handleDrop(e) {
        e.stopPropagation();
        e.preventDefault();
        
        this.classList.remove('drag-over-item');
        
        const sourceIndex = parseInt(e.dataTransfer.getData('text/plain'), 10);
        const targetIndex = parseInt(this.dataset.index, 10);

        if (sourceIndex !== targetIndex && !isNaN(sourceIndex) && !isNaN(targetIndex)) {
            // Remove source item and insert at target
            const temp = filesQueue.splice(sourceIndex, 1)[0];
            filesQueue.splice(targetIndex, 0, temp);
            
            renderQueue();
            updateStats();
            resetResults();
        }
        return false;
    }

    function handleDragEnd() {
        this.classList.remove('dragging');
        const items = queueList.querySelectorAll('.queue-item');
        items.forEach(item => {
            item.classList.remove('drag-over-item');
        });
    }

    // --- 6. Statistics & Config States ---
    function updateStats() {
        const fileCount = filesQueue.length;
        fileCountSpan.textContent = `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`;

        let totalSize = 0;
        let docxCount = 0;
        let pdfCount = 0;

        filesQueue.forEach(item => {
            totalSize += item.size;
            if (item.type === 'docx') docxCount++;
            if (item.type === 'pdf') pdfCount++;
        });

        totalSizeSpan.textContent = formatBytes(totalSize);

        // Est Size Math
        let estSize = 0;
        const outputFormat = document.querySelector('input[name="output-format"]:checked').value;

        if (outputFormat === 'pdf') {
            // PDF estimates
            // If we have docx, conversion to canvas PDF yields larger documents
            // We assume a rendered docx canvas page to be ~800KB. Estimate 2 pages per docx = 1.6MB.
            estSize = (pdfCount * 0.95 * 1024 * 1024) + (docxCount * 1.5 * 1024 * 1024);
            // If totalSize is larger, use totalSize as floor
            if (estSize < totalSize) {
                estSize = totalSize * 0.95;
            }
        } else {
            // DOCX estimates (mammoth text merging)
            estSize = totalSize * 0.85;
        }

        estSizeSpan.textContent = formatBytes(Math.max(estSize, 0));

        // Enable / Disable DOCX output based on PDF existence
        if (pdfCount > 0) {
            formatDocxInput.disabled = true;
            docxContainer.classList.add('disabled-opacity');
            docxWarning.classList.remove('hidden');
            // Force PDF check if DOCX was checked
            if (formatDocxInput.checked) {
                formatPdfInput.checked = true;
                updateStats(); // recurse once
            }
        } else {
            formatDocxInput.disabled = false;
            docxContainer.classList.remove('disabled-opacity');
            docxWarning.classList.add('hidden');
        }

        // Enable / Disable Merge Button
        if (fileCount >= 2) {
            btnMerge.disabled = false;
            mergeDisabledHelp.classList.add('hidden');
        } else {
            btnMerge.disabled = true;
            mergeDisabledHelp.classList.remove('hidden');
        }
    }

    // Format listeners
    formatPdfInput.addEventListener('change', updateStats);
    formatDocxInput.addEventListener('change', updateStats);

    // --- 7. Merging Operations ---
    async function startMerging() {
        if (filesQueue.length < 2) return;

        isProcessing = true;
        mergedBlob = null;
        
        // UI states
        btnMerge.disabled = true;
        disableQueueInteractions(true);
        progressCard.classList.remove('hidden');
        resultCard.classList.add('hidden');
        errorCard.classList.add('hidden');
        
        progressLog.innerHTML = '';
        progressBar.style.width = '0%';
        progressStatus.textContent = 'Initializing merging process...';
        
        log('Starting merge task...', 'info');
        
        const outputFormat = document.querySelector('input[name="output-format"]:checked').value;
        
        try {
            if (outputFormat === 'pdf') {
                await mergeToPdf();
            } else {
                await mergeToDocx();
            }
        } catch (error) {
            console.error(error);
            log(`Merging failed: ${error.message}`, 'error');
            progressCard.classList.add('hidden');
            errorCard.classList.remove('hidden');
            errorMessageText.textContent = `Merging failed: ${error.message}. Please check if any of the files are corrupted or password-protected.`;
            isProcessing = false;
            updateStats();
            disableQueueInteractions(false);
        }
    }

    btnMerge.addEventListener('click', startMerging);

    // --- PDF Merging Core ---
    async function mergeToPdf() {
        updateProgress(5, 'Loading core PDF dependency (pdf-lib)...');
        await lazyLoadScript('pdfLib');

        const { PDFDocument } = PDFLib;
        const mergedPdf = await PDFDocument.create();
        
        // Check if DOCX conversion is needed
        const hasDocx = filesQueue.some(item => item.type === 'docx');
        if (hasDocx) {
            updateProgress(10, 'Loading DOCX layout engines (jszip, docx-preview, html2canvas, jspdf)...');
            await lazyLoadScript('jszip');
            await lazyLoadScript('docxPreview');
            await lazyLoadScript('html2canvas');
            await lazyLoadScript('jspdf');
        }

        const totalFiles = filesQueue.length;
        
        for (let i = 0; i < totalFiles; i++) {
            const item = filesQueue[i];
            const filePercentStart = 15 + (i / totalFiles) * 75;
            
            updateProgress(filePercentStart, `Reading file ${i+1}/${totalFiles}: ${item.name}...`);
            
            let pdfBytes;
            if (item.type === 'pdf') {
                pdfBytes = await readFileAsArrayBuffer(item.file);
            } else {
                updateProgress(filePercentStart + (1 / totalFiles) * 20, `Converting Word document "${item.name}" to PDF in browser...`);
                pdfBytes = await convertDocxToPdfBytes(item.file);
            }

            updateProgress(filePercentStart + (1 / totalFiles) * 50, `Injecting pages from "${item.name}" into merge pool...`);
            
            try {
                const pdfDoc = await PDFDocument.load(pdfBytes);
                const copiedPages = await mergedPdf.copyPages(pdfDoc, pdfDoc.getPageIndices());
                copiedPages.forEach((page) => mergedPdf.addPage(page));
                log(`Successfully merged: ${item.name}`, 'success');
            } catch (err) {
                throw new Error(`Failed to read PDF pages from "${item.name}". The file might be password protected, restricted, or corrupted.`);
            }
        }

        updateProgress(95, 'Synthesizing final combined PDF metadata...');
        const mergedPdfBytes = await mergedPdf.save();
        
        mergedBlob = new Blob([mergedPdfBytes], { type: 'application/pdf' });
        mergedFileName = `merged_${Date.now()}.pdf`;
        
        updateProgress(100, 'Success!');
        log('Final PDF document compiled successfully!', 'success');
        
        // Show result
        setTimeout(() => {
            progressCard.classList.add('hidden');
            resultCard.classList.remove('hidden');
            resultFileSize.textContent = formatBytes(mergedBlob.size);
            resultPartsCount.textContent = `${mergedPdf.getPageCount()} pages`;
            
            isProcessing = false;
            updateStats();
            disableQueueInteractions(false);
        }, 600);
    }

    // --- DOCX Merging Core ---
    async function mergeToDocx() {
        updateProgress(10, 'Loading Word engine dependencies (mammoth, html-docx)...');
        await lazyLoadScript('jszip'); // required for html-docx
        await lazyLoadScript('mammoth');
        await lazyLoadScript('htmlDocx');

        const totalFiles = filesQueue.length;
        const htmlSections = [];

        for (let i = 0; i < totalFiles; i++) {
            const item = filesQueue[i];
            const filePercentStart = 20 + (i / totalFiles) * 60;
            
            updateProgress(filePercentStart, `Extracting structures from document ${i+1}/${totalFiles}: ${item.name}...`);
            
            const arrayBuffer = await readFileAsArrayBuffer(item.file);
            
            try {
                const result = await mammoth.convertToHtml({ arrayBuffer: arrayBuffer });
                if (result.messages && result.messages.length > 0) {
                    console.log('Mammoth messages:', result.messages);
                }
                
                // Add page break styles between documents
                htmlSections.push(`
                    <div class="docx-section-content" style="font-family: Arial, sans-serif; line-height: 1.6; margin: 1in;">
                        <!-- Source Document: ${escapeHtml(item.name)} -->
                        ${result.value}
                    </div>
                `);
                
                log(`Successfully extracted content from: ${item.name}`, 'success');
            } catch (err) {
                throw new Error(`Failed to extract text from Word document "${item.name}". The file structure is invalid or corrupt.`);
            }
        }

        updateProgress(85, 'Assembling combined HTML layouts...');
        
        // Page break in Word using inline CSS page-break-after or specific Word XML equivalents
        // html-docx-js supports standard `<br style="page-break-before: always" />` or `<div style="page-break-after: always"></div>`
        const mergedHtml = htmlSections.join('<br style="page-break-before: always; clear: both;" />');
        
        // Wrapping in HTML body structure
        const fullHtmlString = `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <title>Merged Document</title>
                <style>
                    body { font-family: 'Arial', sans-serif; font-size: 11pt; line-height: 1.5; }
                    p { margin-bottom: 8pt; }
                    h1 { font-size: 18pt; font-weight: bold; margin-top: 12pt; margin-bottom: 6pt; }
                    h2 { font-size: 14pt; font-weight: bold; margin-top: 12pt; margin-bottom: 4pt; }
                    h3 { font-size: 12pt; font-weight: bold; margin-top: 12pt; margin-bottom: 4pt; }
                    table { border-collapse: collapse; width: 100%; margin-bottom: 10pt; }
                    th, td { border: 1px solid #cccccc; padding: 6px; text-align: left; }
                    th { background-color: #f2f2f2; font-weight: bold; }
                </style>
            </head>
            <body>
                ${mergedHtml}
            </body>
            </html>
        `;

        updateProgress(95, 'Synthesizing output Word (.docx) XML binaries...');
        
        try {
            // Check if global is resolved
            const builder = window.htmlDocx || window.html_docx;
            if (!builder || typeof builder.asBlob !== 'function') {
                throw new Error('Word compiler library did not initialize correctly.');
            }
            
            mergedBlob = builder.asBlob(fullHtmlString);
            mergedFileName = `merged_${Date.now()}.docx`;
            
            updateProgress(100, 'Success!');
            log('Final Word document compiled successfully!', 'success');
            
            setTimeout(() => {
                progressCard.classList.add('hidden');
                resultCard.classList.remove('hidden');
                resultFileSize.textContent = formatBytes(mergedBlob.size);
                resultPartsCount.textContent = `${totalFiles} documents merged`;
                
                isProcessing = false;
                updateStats();
                disableQueueInteractions(false);
            }, 600);
        } catch (err) {
            throw new Error(`Word formatting failed: ${err.message}`);
        }
    }

    // --- DOCX-to-PDF Conversion Core Helper ---
    async function convertDocxToPdfBytes(file) {
        const arrayBuffer = await readFileAsArrayBuffer(file);
        
        // Create dynamic hidden canvas renderer container
        const container = document.createElement('div');
        container.style.position = 'absolute';
        container.style.left = '-9999px';
        container.style.top = '0';
        container.style.width = '816px'; // standard 8.5in width at 96 DPI
        container.style.backgroundColor = '#ffffff';
        container.style.padding = '20px';
        container.style.boxSizing = 'border-box';
        document.body.appendChild(container);

        try {
            log(`Rendering Word layout for "${file.name}" in background canvas...`, 'info');
            
            // docx-preview rendering call
            await docx.renderAsync(arrayBuffer, container, null, {
                className: "docx-rendered",
                inWrapper: false,
                ignoreWidth: false,
                ignoreHeight: false,
                debug: false
            });

            // Wait brief moment for layout/images load
            await new Promise(resolve => setTimeout(resolve, 800));

            // Select individual pages or fallback to sections
            let pages = container.querySelectorAll('.docx-rendered > section') || [];
            if (pages.length === 0) {
                pages = container.querySelectorAll('section');
            }
            if (pages.length === 0) {
                pages = [container];
            }

            log(`Rasterizing ${pages.length} document layouts to PDF vectors...`, 'info');

            // Initialize jsPDF
            const { jsPDF } = window.jspdf;
            const pdf = new jsPDF({
                orientation: 'p',
                unit: 'mm',
                format: 'a4'
            });

            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = pdf.internal.pageSize.getHeight();

            for (let idx = 0; idx < pages.length; idx++) {
                const pageEl = pages[idx];
                pageEl.style.backgroundColor = '#ffffff';
                
                const canvas = await html2canvas(pageEl, {
                    scale: 1.5, // 1.5x scale maintains excellent layout balance & reasonable memory use
                    useCORS: true,
                    logging: false,
                    backgroundColor: '#ffffff'
                });

                const imgData = canvas.toDataURL('image/jpeg', 0.9);
                
                if (idx > 0) {
                    pdf.addPage();
                }

                // Add image to full page size
                pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
            }

            const pdfArrayBuffer = pdf.output('arraybuffer');
            return pdfArrayBuffer;
        } finally {
            document.body.removeChild(container);
        }
    }

    // --- Download Result Event ---
    btnDownload.addEventListener('click', () => {
        if (!mergedBlob || !mergedFileName) return;
        
        const url = URL.createObjectURL(mergedBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = escapeHtml(mergedFileName);
        document.body.appendChild(a);
        a.click();
        
        // Clean up
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 100);
    });

    // --- Helpers ---
    function readFileAsArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsArrayBuffer(file);
        });
    }

    function updateProgress(percent, statusText) {
        progressBar.style.width = `${percent}%`;
        progressStatus.textContent = statusText;
    }

    function log(message, type = 'info') {
        const entry = document.createElement('div');
        entry.className = `log-entry log-${type}`;
        entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
        progressLog.appendChild(entry);
        progressLog.scrollTop = progressLog.scrollHeight;
    }

    function showToast(message) {
        duplicateWarningText.textContent = message;
        duplicateWarning.classList.remove('hidden');
        // Auto hide after 8s
        setTimeout(() => {
            duplicateWarning.classList.add('hidden');
        }, 8000);
    }

    function disableQueueInteractions(disable) {
        // Disable file dragging and action buttons
        const dropzoneSection = document.querySelector('.dropzone-section');
        if (disable) {
            dropzoneSection.style.pointerEvents = 'none';
            dropzoneSection.style.opacity = '0.5';
            document.querySelectorAll('.btn-remove, .btn-reorder, #clear-all').forEach(btn => {
                btn.disabled = true;
            });
            document.querySelectorAll('.queue-item').forEach(item => {
                item.removeAttribute('draggable');
            });
        } else {
            dropzoneSection.style.pointerEvents = 'auto';
            dropzoneSection.style.opacity = '1';
            document.querySelectorAll('.btn-remove, .btn-reorder, #clear-all').forEach(btn => {
                btn.disabled = false;
            });
            document.querySelectorAll('.queue-item').forEach(item => {
                item.setAttribute('draggable', 'true');
            });
        }
    }

    function resetResults() {
        resultCard.classList.add('hidden');
        errorCard.classList.add('hidden');
        progressCard.classList.add('hidden');
        mergedBlob = null;
        mergedFileName = '';
    }

    function formatBytes(bytes, decimals = 2) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    function escapeHtml(unsafe) {
        return unsafe
             .replace(/&/g, "&amp;")
             .replace(/</g, "&lt;")
             .replace(/>/g, "&gt;")
             .replace(/"/g, "&quot;")
             .replace(/'/g, "&#039;");
    }

    // Initialize Page
    initTheme();
})();
